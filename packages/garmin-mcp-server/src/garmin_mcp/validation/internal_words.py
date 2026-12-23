"""Internal-word guard for prose the athlete reads (Issue #1847).

A table or field name (``training_blocks``), a bare status value
(``undertraining``) or the word CONTEXT means something to the coach that wrote
the sentence and nothing to the athlete who reads it on the web app. Like the
emoji guard (:mod:`garmin_mcp.validation.pictographs`), the rule lives here once
and is enforced at every write that stores such prose.

Only sentences are read: a string without Japanese text is a data value
(``threshold_cruise``, an evidence key) and keeps its English key. A cutback
rule's ``trigger`` is a condition, not prose, so it is exempt by default.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Iterator
from typing import Any

# Status and boolean values the tools return, which are not Japanese loanwords.
_STATUS_VALUES = (
    "undertraining",
    "optimal",
    "caution",
    "insufficient",
    "improving",
    "worsening",
    "stable",
    "true",
    "false",
    "null",
)

_URL_RE = re.compile(r"https?://[!-~]+")
_JAPANESE_RE = re.compile(r"[ぁ-んァ-ヶ一-龠]")
# ASCII lookarounds, not ``\b``: Japanese characters are word characters too.
INTERNAL_WORD_RE: re.Pattern[str] = re.compile(
    r"(?<![A-Za-z0-9_])(?:"
    r"[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+"
    r"|CONTEXT|REPORT"
    r"|blocks? ?\d+"
    rf"|{'|'.join(_STATUS_VALUES)}"
    r")(?![A-Za-z0-9_])"
)

DEFAULT_EXEMPT_KEYS: frozenset[str] = frozenset({"trigger"})


def _strings(obj: Any, exempt: frozenset[str], path: str) -> Iterator[tuple[str, str]]:
    if isinstance(obj, str):
        yield path or "<value>", obj
    elif isinstance(obj, dict):
        for key, value in obj.items():
            if key not in exempt:
                yield from _strings(value, exempt, f"{path}.{key}" if path else key)
    elif isinstance(obj, (list, tuple)):
        for index, value in enumerate(obj):
            yield from _strings(value, exempt, f"{path}[{index}]")


def find_internal_words(
    obj: Any, *, exempt_keys: Iterable[str] = DEFAULT_EXEMPT_KEYS
) -> list[str]:
    """``path (word, word)`` for each sentence of ``obj`` with internal words.

    Walks dicts, lists and strings; keys named in ``exempt_keys`` are skipped at
    every depth.
    """
    hits: list[str] = []
    for path, text in _strings(obj, frozenset(exempt_keys), ""):
        if not _JAPANESE_RE.search(text):
            continue
        words = dict.fromkeys(INTERNAL_WORD_RE.findall(_URL_RE.sub(" ", text)))
        if words:
            hits.append(f"{path} ({', '.join(words)})")
    return hits


def internal_words_message(hits: list[str]) -> str:
    """The refusal a writer rewrites from."""
    return (
        f"internal words in prose at {'; '.join(hits)}; the athlete reads this "
        "text, so say what each one means in Japanese instead"
    )


def reject_internal_words(
    obj: Any, *, where: str, exempt_keys: Iterable[str] = DEFAULT_EXEMPT_KEYS
) -> None:
    """Raise ``ValueError`` naming every path and internal word of ``obj``."""
    hits = find_internal_words(obj, exempt_keys=exempt_keys)
    if hits:
        raise ValueError(f"{where}: {internal_words_message(hits)}")
