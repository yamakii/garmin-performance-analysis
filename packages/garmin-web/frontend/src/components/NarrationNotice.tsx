import type { JSX } from "react";
import { useNarrationNotice } from "../api/hooks";
import { shortDay } from "./timeAxis";

/**
 * One line while last week's narration should exist and does not (#1880). The
 * narration is written unattended, so nothing else would say that it
 * stopped. Shows nothing otherwise, while loading, and when the check fails.
 */
export default function NarrationNotice(): JSX.Element | null {
  const notice = useNarrationNotice().data;
  if (notice == null) {
    return null;
  }
  const reason =
    notice.reason === "sync" ? "データの同期ができていません。" : "";
  return (
    <p role="status" className="text-[15px] leading-[1.7] text-ink-soft">
      {`${shortDay(notice.period_start)}〜${shortDay(notice.period_end)} の解説を作れていません。${reason}`}
    </p>
  );
}
