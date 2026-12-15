/**
 * Recover from an expired Cloudflare Access session on the remote site (#1685).
 *
 * Behind Access, an expired session turns every `/api` fetch into a redirect to
 * the Access login page on another origin. `fetch` cannot follow that across
 * origins, so it rejects with a TypeError and each card would sit in its error
 * state. A full page load goes through the login and comes back, so on such a
 * failure the page reloads once. Locally (loopback hosts) a TypeError means the
 * dev server is down, so nothing happens there; a short guard stops a loop if
 * the reload does not help.
 */

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const RELOAD_GUARD_MS = 30_000;
const STORAGE_KEY = "garmin-web:access-reload-at";

export function shouldReloadForAccess(
  error: unknown,
  hostname: string,
  lastReloadAt: number | null,
  now: number,
): boolean {
  if (!(error instanceof TypeError)) return false;
  if (LOOPBACK_HOSTNAMES.has(hostname)) return false;
  if (lastReloadAt !== null && now - lastReloadAt < RELOAD_GUARD_MS) {
    return false;
  }
  return true;
}

function readLastReload(): number | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    return raw === null ? null : Number(raw);
  } catch {
    return null;
  }
}

export function handleQueryError(error: unknown): void {
  const now = Date.now();
  if (!shouldReloadForAccess(error, window.location.hostname, readLastReload(), now)) {
    return;
  }
  try {
    window.sessionStorage.setItem(STORAGE_KEY, String(now));
  } catch {
    // Storage unavailable: without the guard, do not risk a reload loop.
    return;
  }
  window.location.reload();
}
