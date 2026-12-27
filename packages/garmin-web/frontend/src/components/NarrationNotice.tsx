import type { JSX } from "react";
import { useNarrationNotice } from "../api/hooks";
import { shortDay } from "./timeAxis";

/** What stopped the narration, for the reasons the reader can act on. */
const REASONS: Record<string, string> = {
  sign_in: "Claude のサインインが切れています。",
  usage_limit: "Claude の使用量が上限に達しました。",
  sync: "データの同期ができていません。",
  prose: "文章が保存前の確認に通りませんでした。",
  permission: "許可していない操作が必要になり、止まりました。",
};

/**
 * One line while last week's narration should exist and does not (#1880). The
 * narration is made unattended on the PC, so nothing else would say that it
 * stopped. Shows nothing otherwise, while loading, and when the check fails.
 */
export default function NarrationNotice(): JSX.Element | null {
  const notice = useNarrationNotice().data;
  if (notice == null) {
    return null;
  }
  const reason = notice.reason != null ? REASONS[notice.reason] : undefined;
  return (
    <p role="status" className="text-[15px] leading-[1.7] text-ink-soft">
      {`${shortDay(notice.period_start)}〜${shortDay(notice.period_end)} の解説を作れていません。${reason ?? ""}`}
    </p>
  );
}
