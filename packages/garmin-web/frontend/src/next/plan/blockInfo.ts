import type { TrainingBlockDetail } from "../../types";

export type Dated = TrainingBlockDetail & { start_date: string; end_date: string };

export function isDated(block: TrainingBlockDetail): block is Dated {
  return block.start_date != null && block.end_date != null;
}

/** "ポイント練習は週2回。体重は維持。" */
export function blockRules(block: TrainingBlockDetail): string {
  const { quality_sessions_per_week: quality, weight_mode: weight } = block;
  return [
    ...(quality != null
      ? [quality > 0 ? `ポイント練習は週${quality}回。` : "ポイント練習は入れません。"]
      : []),
    ...(weight != null && weight !== "" ? [`体重は${weight}。`] : []),
  ].join("");
}

/** The block today is in. */
export function currentBlock(
  blocks: TrainingBlockDetail[],
  today: string,
): TrainingBlockDetail | null {
  return (
    blocks.find(
      (block) =>
        isDated(block) && block.start_date <= today && today <= block.end_date,
    ) ?? null
  );
}
