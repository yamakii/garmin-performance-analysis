import { useMemo, type JSX, type ReactNode } from "react";
import EChart from "../EChart";
import SectionBlock from "../SectionBlock";
import StatusBadge, { type StatusTone } from "../StatusBadge";
import type { EChartsOption } from "../../lib/echarts";
import {
  AXIS_LABEL_COLOR,
  CHART_FONT_FAMILY,
  CHART_FONT_SIZE,
  GRID_LINE_COLOR,
  INK_COLOR,
  METRIC_COLORS,
  METRIC_DECIMALS,
} from "../chartTheme";
import { axisRangeFor, axisUnitFor, threeTickAxis } from "../timeSeriesAxis";
import { formatNumber } from "../../utils/formatNumber";
import { robustAxisBounds } from "../../utils/robustBounds";
import {
  elevationSpan,
  formatPaceLabel,
  rawPoints,
  segmentMeans,
  type FlowPoint,
} from "../../utils/runFlowSeries";
import type {
  RunFlowData,
  RunFlowSegment,
  RunMoment,
  RunMomentVerdict,
  RunNoteTimelineItem,
  RunPurpose,
  TimeSeriesResponse,
} from "../../types";

/** Scene numbers, matching the list under the chart. */
export const SCENE_MARKERS = ["①", "②", "③", "④", "⑤"];

/**
 * The two ink washes the scene bands alternate between.
 *
 * Adjacent scenes are the normal case (a climb straight into a fade), and one
 * tint for all of them fuses them into a single grey slab that says nothing
 * about where one ends and the next begins. Two washes plus the hairline at
 * each boundary keep them countable (#1252).
 */
export const SCENE_TINTS = ["rgba(28,27,24,0.04)", "rgba(28,27,24,0.09)"];

/** Japanese name per scene kind, for a scene the coach wrote nothing about. */
const KIND_LABELS: Record<string, string> = {
  start: "入り",
  fast_start: "速い入り",
  climb: "登り",
  fade: "ペース低下",
  // The run stopped delivering its purpose (#1340) -- a harder break than the
  // gentle pace loss `fade` names above.
  breakdown: "崩れ",
  surge: "ペースアップ",
  progression: "ビルドアップ",
  strong_finish: "終盤の粘り",
  walk_break: "歩き",
  ceiling_touch: "上限到達",
  self_correction: "立て直し",
  steady: "一定ペース",
  warmup: "ウォームアップ",
  rep: "レップ",
  rest: "レスト",
  work_set: "本編",
  main: "本編",
  cooldown: "クールダウン",
  strides: "流し",
};

/**
 * The badge a scene's purpose verdict is shown with (#1315). Only a concern
 * takes colour: an acceptable or neutral scene is context for this run's
 * purpose, and tinting it would read as a finding.
 */
export const POLICY_BADGES: Record<
  RunMomentVerdict,
  { label: string; tone: StatusTone }
> = {
  concern: { label: "懸念", tone: "warn" },
  acceptable: { label: "許容", tone: "info" },
  neutral: { label: "参考", tone: "info" },
};

const GRID_SIDES = { left: 44, right: 8 } as const;

/**
 * The metrics a panel can be drawn for, in the order the panels stack, and
 * what the row above each panel calls it (#1766).
 */
export const FLOW_METRICS: { key: string; label: string; title: string }[] = [
  { key: "speed", label: "ペース", title: "ペース /km（上が速い）" },
  { key: "heart_rate", label: "心拍", title: "心拍 bpm" },
  { key: "cadence", label: "ケイデンス", title: "ケイデンス spm" },
  { key: "ground_contact_time", label: "接地時間", title: "接地時間 ms" },
  { key: "power", label: "パワー", title: "パワー W" },
  { key: "vertical_oscillation", label: "上下動", title: "上下動 cm" },
  { key: "vertical_ratio", label: "上下動比", title: "上下動比 %" },
];

/** The two panels a run is read by before the reader asks for more. */
export const DEFAULT_FLOW_METRICS = ["speed", "heart_rate"];

/** Plot height per panel; a metric the reader adds gets a smaller one. */
const PANEL_HEIGHT: Record<string, number> = { speed: 96, heart_rate: 84 };
const EXTRA_PANEL_HEIGHT = 56;
const ELEVATION_HEIGHT = 32;
/** The row a panel's name sits in, so it can never land on a tick label. */
const TITLE_ROW = 22;
const PANEL_GAP = 12;
/** The row of band captions above the first panel, on a structured run. */
const CAPTION_ROW = 22;

/** ECharts' default distance between an axis and its tick labels. */
const AXIS_LABEL_MARGIN = 8;

interface PanelBox {
  key: string;
  titleTop: number;
  grid: { left: number; right: number; top: number; height: number };
}

interface FlowLayout {
  caption: PanelBox["grid"];
  panels: PanelBox[];
  /**
   * Top of the axis-unit line, a row of its own *below* the tick labels.
   *
   * ECharts' `nameLocation: "end"` puts the unit at the end of the tick row,
   * where it reads as part of the last tick: "25" + "km" was read as "2km" on
   * the shipped page, and at 400 px "35" and "分" overlapped outright (#1269).
   */
  unitTop: number;
  height: number;
}

/** Where every panel sits, top to bottom, in chart pixels. */
export function flowLayout(
  metrics: string[],
  { captions, elevation }: { captions: boolean; elevation: boolean },
): FlowLayout {
  let y = captions ? CAPTION_ROW : 0;
  const keys = elevation ? [...metrics, "elevation"] : metrics;
  const panels = keys.map((key): PanelBox => {
    const height =
      key === "elevation"
        ? ELEVATION_HEIGHT
        : (PANEL_HEIGHT[key] ?? EXTRA_PANEL_HEIGHT);
    const box = {
      key,
      titleTop: y + 2,
      grid: { ...GRID_SIDES, top: y + TITLE_ROW, height },
    };
    y += TITLE_ROW + height + PANEL_GAP;
    return box;
  });
  const unitTop =
    y - PANEL_GAP + AXIS_LABEL_MARGIN + CHART_FONT_SIZE + 4;
  return {
    caption: { ...GRID_SIDES, top: 4, height: captions ? 16 : 1 },
    panels,
    unitTop,
    height: unitTop + CHART_FONT_SIZE + 2,
  };
}

/**
 * Chart width the caption widths are judged against.
 *
 * A band's width in pixels depends on the container, which the option builder
 * cannot measure. The reference is the page's content column on a laptop; a
 * band that carries its step's name here still carries it at 400 px, only
 * tighter — and a band too narrow for a name at this width would be unreadable
 * at any width.
 */
export const REFERENCE_CHART_WIDTH_PX = 720;
/** A band narrower than this shows its scene number alone. */
export const CAPTION_MIN_PX = 64;

/** Above this distance an integer tick per kilometre crowds the axis. */
const DENSE_AXIS_MAX_KM = 12;
/** Ticks every 5 minutes on a time axis, every 5 km on a long distance one. */
const COARSE_AXIS_INTERVAL = 5;

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** `value` printed the way its metric is read: 6:40 for pace, 172 for spm. */
function metricValue(key: string, value: number | null): string {
  if (value == null) {
    return "-";
  }
  return key === "speed"
    ? formatPaceLabel(value)
    : formatNumber(value, METRIC_DECIMALS[key] ?? 1);
}

/** The axis a run is drawn on: its unit, its extent and its tick spacing. */
export function flowAxis(flow: RunFlowData): {
  unit: string;
  max: number;
  interval: number;
} {
  if (flow.axis === "time") {
    return {
      unit: "分",
      max: round3(flow.total_s / 60),
      interval: COARSE_AXIS_INTERVAL,
    };
  }
  return {
    unit: "km",
    max: round3(flow.total_km),
    interval: flow.total_km <= DENSE_AXIS_MAX_KM ? 1 : COARSE_AXIS_INTERVAL,
  };
}

/** Where one drawn segment starts and ends, in the axis' own unit. */
function segmentSpan(
  flow: RunFlowData,
  segment: RunFlowSegment,
): [number, number] {
  return flow.axis === "time"
    ? [round3(segment.start_s / 60), round3(segment.end_s / 60)]
    : [round3(segment.start_km), round3(segment.end_km)];
}

/**
 * The invisible series that answers the tooltip (#1285).
 *
 * A step is drawn as two points, and ECharts' axis tooltip reports the nearest
 * *point*: both ends of a boundary (pace twice), only the closest series per
 * axis (the ring beat the average line, so 心拍 vanished), one header per axis
 * at the snapped value ("1.00" and "1.50"). It cannot describe step-shaped
 * data, so the drawn series opt out and this one stands in for the segment.
 */
export const CARRIER_SERIES_NAME = "区間";

/** How far inside its segment a carrier point sits, as a share of the axis. */
const CARRIER_INSET_SHARE = 1 / 2000;

/**
 * Two points per segment, just inside each end. For a pointer anywhere in a
 * segment the nearest of these is in the same segment — its own edge point is
 * `d − ε` away and the neighbour's `d + ε` — whatever the widths. A midpoint
 * would hand the last 400 m of a kilometre to the 0.18 km rest beside it.
 */
function carrierPoints(flow: RunFlowData, axisMax: number): [number, number][] {
  const inset = axisMax * CARRIER_INSET_SHARE;
  return flow.segments.flatMap((segment): [number, number][] => {
    const [from, to] = segmentSpan(flow, segment);
    const reach = Math.min(inset, (to - from) / 4);
    return [
      [from + reach, 0],
      [to - reach, 0],
    ];
  });
}

/** The segment drawn at `x`; a boundary belongs to the one that starts there. */
export function segmentAt(flow: RunFlowData, x: number): RunFlowSegment | null {
  if (!Number.isFinite(x)) {
    return null;
  }
  let found: RunFlowSegment | null = null;
  for (const segment of flow.segments) {
    const [from, to] = segmentSpan(flow, segment);
    if (x >= from && x <= to) {
      found = segment;
    }
  }
  return found;
}

function clock(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** "1.0–2.0 km" on a distance axis, "10:00–13:00" on a time axis. */
function segmentSpanLabel(flow: RunFlowData, segment: RunFlowSegment): string {
  if (flow.axis === "time") {
    return `${clock(segment.start_s)}–${clock(segment.end_s)}`;
  }
  const digits = segment.end_km - segment.start_km < 0.1 ? 2 : 1;
  return `${segment.start_km.toFixed(digits)}–${segment.end_km.toFixed(digits)} km`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * What hovering a segment says: where it was, then one row per series.
 *
 * The step's name leads when the run has steps to tell apart — on a threshold
 * session "1本目" is how the athlete thinks of it, the clock span is where to
 * find it on the axis.
 */
export function segmentTooltipHtml(
  flow: RunFlowData,
  segment: RunFlowSegment,
  /** Rows of the panels the reader added: the metric and its segment mean. */
  extras: { key: string; value: number | null }[] = [],
): string {
  const step =
    flow.steps.length > 1
      ? flow.steps.find((candidate) => candidate.id === segment.step_id)
      : undefined;
  const span = segmentSpanLabel(flow, segment);
  const header = step ? `${escapeHtml(step.label_ja)} · ${span}` : span;

  const line = `display:inline-block;width:12px;height:2px;margin-right:6px;vertical-align:middle;`;
  const none = `display:inline-block;width:12px;margin-right:6px;`;
  const rows: [string, string, string][] = [
    [
      `${line}background:${METRIC_COLORS.speed};`,
      "ペース",
      segment.pace_s_per_km != null
        ? `${formatPaceLabel(segment.pace_s_per_km)}/km`
        : "-",
    ],
    [
      `${line}background:${METRIC_COLORS.heart_rate};`,
      "平均心拍",
      segment.avg_hr != null ? `${Math.round(segment.avg_hr)} bpm` : "-",
    ],
    [
      none,
      "最大心拍",
      segment.max_hr != null ? `${Math.round(segment.max_hr)} bpm` : "-",
    ],
    ...extras.map(({ key, value }): [string, string, string] => [
      `${line}background:${METRIC_COLORS[key] ?? INK_COLOR};`,
      FLOW_METRICS.find((metric) => metric.key === key)?.label ?? key,
      metricValue(key, value),
    ]),
  ];
  const body = rows
    .map(
      ([marker, name, value]) =>
        `<div style="display:flex;justify-content:space-between;gap:16px;">` +
        `<span><span style="${marker}"></span>${name}</span>` +
        `<span style="font-variant-numeric:tabular-nums;">${value}</span></div>`,
    )
    .join("");
  return (
    `<div style="font-family:${CHART_FONT_FAMILY};font-size:${CHART_FONT_SIZE}px;line-height:1.6;">` +
    `<div style="margin-bottom:2px;">${header}</div>${body}</div>`
  );
}

/** The lap numbers a scene happened on, or null when it is a stretch. */
export function momentLaps(moment: RunMoment): number[] | null {
  const laps = moment.facts.split_list;
  if (!Array.isArray(laps) || laps.length === 0) {
    return null;
  }
  const numbers = laps.filter(
    (lap): lap is number => typeof lap === "number" && Number.isFinite(lap),
  );
  return numbers.length > 0 ? numbers : null;
}

/** The span the laps `from..to` cover, or null when none of them is drawn. */
function lapsSpan(
  flow: RunFlowData,
  from: number,
  to: number,
): [number, number] | null {
  const spans = flow.segments
    .filter(
      (segment) => segment.split_to >= from && segment.split_from <= to,
    )
    .map((segment) => segmentSpan(flow, segment));
  if (spans.length === 0) {
    return null;
  }
  return [spans[0][0], spans[spans.length - 1][1]];
}

/** One drawn band: where it sits on the axis and what is written above it. */
export interface SceneBand {
  /** Index of the scene in `moments` — its number and its tint. */
  index: number;
  from: number;
  to: number;
  caption: string;
}

/**
 * The step name a scene may be captioned with, or null for a number alone.
 *
 * A scene that *is* a step is named after it (アップ / 1本目 / R / ダウン). So
 * is a kilometre-unit scene that happens to cover a whole step of a structured
 * run: on the tempo session the widest band read "②" while its neighbours read
 * "① アップ" and "③ ダウン", which made the main set look like the nameless
 * one (#1269).
 */
function stepName(flow: RunFlowData, moment: RunMoment): string | null {
  // The set of reps carries its first rep's step id, but it is not that rep.
  if (moment.kind === "work_set") {
    return KIND_LABELS.work_set;
  }
  if (moment.unit === "step") {
    const step = flow.steps.find((entry) => entry.id === moment.step_id);
    return step?.short_ja ?? (moment.label_ja || null);
  }
  if (flow.steps.length > 1) {
    const step = flow.steps.find(
      (entry) =>
        entry.split_from === moment.split_from &&
        entry.split_to === moment.split_to,
    );
    if (step != null) {
      return step.short_ja;
    }
  }
  return null;
}

/**
 * The bands the chart tints, one entry per drawn area.
 *
 * Every scene gets a band, a one-split scene included — a scene drawn as a
 * zero-width line is invisible. A walk break gets one band per walk lap
 * instead of a single slab from the first stop to the last: the 9/13 run
 * walked at km 14, 20 and 22, and one band over km 13-22 both overstated the
 * break and swallowed the scene that happened at km 17 (#1269).
 */
export function sceneBands(
  flow: RunFlowData,
  moments: RunMoment[],
): SceneBand[] {
  const axis = flowAxis(flow);
  const plotWidth =
    REFERENCE_CHART_WIDTH_PX - GRID_SIDES.left - GRID_SIDES.right;

  return moments.flatMap((moment, index) => {
    const name = stepName(flow, moment);
    const marker = SCENE_MARKERS[index] ?? String(index + 1);
    const laps = momentLaps(moment);
    const spans: [number, number][] =
      laps != null
        ? laps
            .map((lap) => lapsSpan(flow, lap, lap))
            .filter((span): span is [number, number] => span != null)
        : [momentSpan(flow, moment)];

    return spans
      .filter(([from, to]) => to > from)
      .map(([from, to]) => {
        const widthPx =
          axis.max > 0 ? ((to - from) / axis.max) * plotWidth : 0;
        const wide = name != null && widthPx >= CAPTION_MIN_PX;
        return {
          index,
          from,
          to,
          caption: wide ? `${marker} ${name}` : marker,
        };
      });
  });
}

/** Where a scene sits on the axis, falling back to the laps behind it. */
function momentSpan(flow: RunFlowData, moment: RunMoment): [number, number] {
  const span: [number, number] =
    flow.axis === "time"
      ? [round3(moment.t_from_s / 60), round3(moment.t_to_s / 60)]
      : [round3(moment.km_from), round3(moment.km_to)];
  if (span[1] > span[0]) {
    return span;
  }
  return lapsSpan(flow, moment.split_from, moment.split_to) ?? span;
}

/** Whether the run is known to carry no value at all for a metric. */
function isUnrecorded(
  flow: RunFlowData,
  key: string,
  series: TimeSeriesResponse | null,
): boolean {
  const readings = series?.metrics[key];
  return (
    readings != null &&
    rawPoints(flow, series, key).every(([, value]) => value == null) &&
    segmentValues(flow, key, []).every((value) => value == null)
  );
}

/** One value per drawn segment: the report's for pace and HR, else the mean. */
function segmentValues(
  flow: RunFlowData,
  key: string,
  raw: FlowPoint[],
): (number | null)[] {
  if (key === "speed") {
    return flow.segments.map((segment) => segment.pace_s_per_km);
  }
  if (key === "heart_rate") {
    return flow.segments.map((segment) => segment.avg_hr);
  }
  return segmentMeans(
    flow.segments.map((segment) => segmentSpan(flow, segment)),
    raw,
  );
}

/** Just above the 2px under which ECharts drops a piece of a line. */
const SHORTEST_PIECE_PX = 2.2;

/**
 * The thick line: two points per segment, at the segment's value.
 *
 * ECharts' line series skips a piece of 2px or less (`segmentIgnoreThreshold`),
 * so the riser between two kilometres 2 s apart vanished and both were drawn
 * as one slope. Where the riser would be that short (`shortest`, in the
 * panel's own unit) the line is broken instead: both halves stay level, and
 * a 2px stroke leaves no visible gap.
 */
export function stepPoints(
  spans: [number, number][],
  values: (number | null)[],
  shortest: number,
): FlowPoint[] {
  return spans.flatMap(([from, to], index): FlowPoint[] => {
    const value = values[index];
    const next = values[index + 1];
    const points: FlowPoint[] = [
      [from, value],
      [to, value],
    ];
    // A fragment the report left out: nothing is known between the two.
    const apart = index + 1 < spans.length && spans[index + 1][0] > to;
    const tiny =
      value != null &&
      next != null &&
      value !== next &&
      Math.abs(next - value) <= shortest;
    if (apart || tiny) {
      points.push([to, null]);
    }
    return points;
  });
}

/**
 * Readings between these are running or walking, in seconds per km.
 *
 * Faster than 2:00 is a GPS fix jumping, slower than 15:00 a watch that is
 * standing still. On a short run with long stops such readings are most of the
 * samples, so no percentile trims them: the axis reached from below zero to
 * past 100:00 and the pace was a flat line at its edge (#1833).
 */
const FASTEST_READING = 120;
const SLOWEST_READING = 900;

/** The readings a panel's range may be built from. */
function rangeReadings(key: string, raw: FlowPoint[]): (number | null)[] {
  const values = raw.map(([, value]) => value);
  return key === "speed"
    ? values.filter(
        (pace) =>
          pace != null && pace >= FASTEST_READING && pace <= SLOWEST_READING,
      )
    : values;
}

/**
 * The y range of one panel, snapped to three round labels.
 *
 * Built from the segment values and the readings together, so neither line
 * leaves the panel — except for what the robust range trims: a stop at a
 * light, or the first seconds before the heart rate has risen, would squeeze
 * the running itself into a sliver.
 */
function panelAxis(
  key: string,
  steps: (number | null)[],
  raw: FlowPoint[],
  hrCeiling: number | null,
) {
  const readings = rangeReadings(key, raw);
  const own = axisRangeFor(key, steps, hrCeiling);
  const drawn = steps.filter((value) => value != null);
  if (key === "speed" && drawn.length === 1) {
    // A lone kilometre has no spread to pad, and would lie on the panel's edge.
    own.lo -= axisUnitFor(key, own.lo, own.hi);
    own.hi += axisUnitFor(key, own.lo, own.hi);
  }
  const fromRaw = robustAxisBounds(readings);
  const peak =
    key === "heart_rate"
      ? Math.max(...readings.filter((value) => value != null))
      : -Infinity;
  const stepsDrawn = drawn.length > 0;
  const lo = Math.min(
    stepsDrawn ? own.lo : Infinity,
    fromRaw?.min ?? Infinity,
  );
  const hi = Math.max(
    stepsDrawn ? own.hi : -Infinity,
    fromRaw?.max ?? -Infinity,
    peak,
  );
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    return threeTickAxis(0, 1, 1);
  }
  return threeTickAxis(lo, hi, axisUnitFor(key, lo, hi));
}

/**
 * The chart the run's shape is read off: pace above, heart rate below, the
 * climb under both.
 *
 * The panels are stacked on a shared axis rather than overlaid on dual axes: a
 * pace line and an HR line share no unit and no scale, so a crossing of the
 * two means nothing and the reader spends their attention deciding which axis
 * each line belongs to. Stacked, each panel is read on its own and the
 * position they share does the comparing.
 *
 * That shared axis is a *real quantity* — kilometres run, or minutes elapsed —
 * never a category axis of split numbers. On the shipped page a 5 km run with
 * two lap presses drew an axis running to 7, leaving the right third empty,
 * and a 0.6 km manual lap was as wide as a kilometre (#1269). Each segment is
 * therefore drawn as a step over the span it actually covered, and the report
 * decides which segments exist, so pace, average HR and max HR always describe
 * the same splits.
 *
 * The thick step is the segment, the thin line under it the readings the step
 * averages (#1766). They used to be two charts at two ends of the page on two
 * different axes, and the reader had to line them up.
 */
export function runFlowOption(
  flow: RunFlowData,
  moments: RunMoment[],
  hrCeiling: number | null,
  {
    series = null,
    metrics = DEFAULT_FLOW_METRICS,
  }: { series?: TimeSeriesResponse | null; metrics?: string[] } = {},
): EChartsOption {
  const axis = flowAxis(flow);
  const bands = sceneBands(flow, moments);
  const elevation = rawPoints(flow, series, "elevation");
  const layout = flowLayout(metrics, {
    captions: bands.length > 0,
    elevation: elevation.length > 0,
  });
  const panels = layout.panels.map((box) => {
    const raw =
      box.key === "elevation" ? elevation : rawPoints(flow, series, box.key);
    const values =
      box.key === "elevation" ? [] : segmentValues(flow, box.key, raw);
    return {
      ...box,
      raw,
      values,
      axis:
        box.key === "elevation"
          ? null
          : panelAxis(box.key, values, raw, hrCeiling),
      color: METRIC_COLORS[box.key] ?? INK_COLOR,
    };
  });
  const extras = panels.filter(
    ({ key }) => !["speed", "heart_rate", "elevation"].includes(key),
  );

  // The wash only: the number lives in the caption row above the plot, where
  // it cannot land on a y-axis label.
  const markArea = {
    silent: true,
    data: bands.map((band) => [
      {
        xAxis: band.from,
        itemStyle: { color: SCENE_TINTS[band.index % SCENE_TINTS.length] },
      },
      { xAxis: band.to },
    ]),
  };

  // A hairline where each band starts: without it two adjacent washes read as
  // one band with a slight gradient.
  const boundaries = bands.map((band) => ({
    xAxis: band.from,
    lineStyle: { color: GRID_LINE_COLOR, type: "solid" as const, width: 1 },
    label: { show: false },
  }));

  const text = (
    content: string,
    top: number,
    align: "left" | "right",
    fill: string,
  ) => ({
    type: "text" as const,
    ...(align === "left"
      ? { left: GRID_SIDES.left }
      : { right: GRID_SIDES.right }),
    top,
    silent: true,
    style: {
      text: content,
      fill,
      fontSize: CHART_FONT_SIZE,
      fontFamily: CHART_FONT_FAMILY,
      align,
    },
  });

  return {
    animation: false,
    textStyle: {
      fontSize: CHART_FONT_SIZE,
      fontFamily: CHART_FONT_FAMILY,
      color: AXIS_LABEL_COLOR,
    },
    axisPointer: { link: [{ xAxisIndex: "all" }] },
    // Built per segment, from the carrier series alone (#1285).
    tooltip: {
      trigger: "axis",
      confine: true,
      formatter: (params: unknown) => {
        const first = (Array.isArray(params) ? params[0] : params) as
          | { axisValue?: unknown; value?: unknown }
          | undefined;
        const raw =
          first?.axisValue ??
          (Array.isArray(first?.value) ? first.value[0] : undefined);
        const segment = segmentAt(flow, Number(raw));
        if (segment == null) {
          return "";
        }
        const index = flow.segments.indexOf(segment);
        return segmentTooltipHtml(
          flow,
          segment,
          extras.map(({ key, values }) => ({ key, value: values[index] })),
        );
      },
    },
    grid: [layout.caption, ...panels.map((panel) => panel.grid)],
    xAxis: [null, ...panels].map((_, index) => ({
      type: "value" as const,
      gridIndex: index,
      min: 0,
      max: axis.max,
      interval: axis.interval,
      axisLabel: {
        // Only the lowest panel carries the tick row; the unit sits below it.
        show: index === panels.length,
        color: AXIS_LABEL_COLOR,
        fontSize: CHART_FONT_SIZE,
        fontFamily: CHART_FONT_FAMILY,
        margin: AXIS_LABEL_MARGIN,
        hideOverlap: true,
        showMaxLabel: false,
      },
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { show: false },
    })),
    yAxis: [
      // The caption row: no scale of its own, it only holds the band labels.
      {
        type: "value" as const,
        gridIndex: 0,
        min: 0,
        max: 1,
        show: false,
      },
      // No axis title on any panel: as the axis' `name` it landed on whatever
      // stood above the panel (#1277). The title has a row of its own instead.
      ...panels.map((panel, index) => {
        if (panel.axis == null) {
          const span = elevationSpan(panel.raw);
          return {
            type: "value" as const,
            gridIndex: index + 1,
            min: span.lo,
            // A flat course must not fill its panel with sensor noise.
            max: Math.max(span.hi, span.lo + 10),
            show: false,
          };
        }
        return {
          type: "value" as const,
          gridIndex: index + 1,
          // Faster at the top: the run reads as it felt.
          inverse: panel.key === "speed",
          min: panel.axis.min,
          max: panel.axis.max,
          interval: panel.axis.interval,
          axisLabel: {
            color: AXIS_LABEL_COLOR,
            fontSize: CHART_FONT_SIZE,
            fontFamily: CHART_FONT_FAMILY,
            hideOverlap: true,
            formatter: (value: number) =>
              panel.key === "speed"
                ? formatPaceLabel(value)
                : String(Math.round(value * 10) / 10),
          },
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { lineStyle: { color: GRID_LINE_COLOR } },
        };
      }),
    ],
    graphic: [
      // Every panel's name, in the row reserved above its plot.
      ...panels.map((panel) =>
        panel.key === "elevation"
          ? text(
              `高低差 ${Math.round(
                elevationSpan(panel.raw).hi - elevationSpan(panel.raw).lo,
              )}m`,
              panel.titleTop,
              "left",
              AXIS_LABEL_COLOR,
            )
          : text(
              FLOW_METRICS.find((metric) => metric.key === panel.key)?.title ??
                panel.key,
              panel.titleTop,
              "left",
              panel.color,
            ),
      ),
      // The cap's value, in the same reserved row: every place inside the
      // plot ended up under a tick label or the line itself (#1277, #1285).
      ...(hrCeiling != null
        ? panels
            .filter((panel) => panel.key === "heart_rate")
            .map((panel) =>
              text(
                `点線は上限 ${Math.round(hrCeiling)}`,
                panel.titleTop,
                "right",
                INK_COLOR,
              ),
            )
        : []),
      // The unit on a line of its own under the tick labels, at the right end
      // where the axis finishes — never appended to the last tick (#1269).
      text(axis.unit, layout.unitTop, "right", AXIS_LABEL_COLOR),
    ],
    series: [
      {
        name: "場面",
        type: "line" as const,
        xAxisIndex: 0,
        yAxisIndex: 0,
        // One invisible point: a series with no data draws no mark area.
        data: [[0, 0]],
        symbol: "none" as const,
        lineStyle: { opacity: 0 },
        silent: true,
        tooltip: { show: false },
        markArea: {
          silent: true,
          data: bands.map((band) => [
            {
              xAxis: band.from,
              itemStyle: { color: "transparent" },
              label: {
                show: true,
                position: "inside" as const,
                formatter: band.caption,
                color: AXIS_LABEL_COLOR,
                fontSize: CHART_FONT_SIZE,
                fontFamily: CHART_FONT_FAMILY,
              },
            },
            { xAxis: band.to },
          ]),
        },
      },
      {
        // Draws nothing: it only gives the tooltip one point to find, inside
        // the segment under the pointer. It lives on the caption axis so the
        // pointer line in the panels follows the mouse instead of snapping to
        // a segment's edge.
        name: CARRIER_SERIES_NAME,
        type: "line" as const,
        xAxisIndex: 0,
        yAxisIndex: 0,
        data: carrierPoints(flow, axis.max),
        symbol: "none" as const,
        lineStyle: { opacity: 0 },
        silent: true,
      },
      ...panels.flatMap((panel, index): object[] => {
        const base = {
          type: "line" as const,
          xAxisIndex: index + 1,
          yAxisIndex: index + 1,
          itemStyle: { color: panel.color },
          showSymbol: false,
          connectNulls: false,
          silent: true,
          tooltip: { show: false },
        };
        if (panel.axis == null) {
          return [
            {
              ...base,
              name: "高度",
              data: panel.raw,
              lineStyle: { color: panel.color, width: 1 },
              areaStyle: {
                color: GRID_LINE_COLOR,
                opacity: 1,
                origin: "start" as const,
              },
            },
          ];
        }
        const name =
          FLOW_METRICS.find((metric) => metric.key === panel.key)?.label ??
          panel.key;
        const { min, max } = panel.axis;
        const thin =
          panel.raw.length === 0
            ? []
            : [
                {
                  ...base,
                  name: `${name}（実測）`,
                  // A reading outside the range is a stop or a spike: a gap
                  // says so, a line clipped at the panel's edge would not.
                  data: panel.raw.map(([x, value]) => [
                    x,
                    value != null && value >= min && value <= max
                      ? value
                      : null,
                  ]),
                  lineStyle: { color: panel.color, width: 1, opacity: 0.35 },
                },
              ];
        const thick = {
          ...base,
          name,
          data: stepPoints(
            flow.segments.map((segment) => segmentSpan(flow, segment)),
            panel.values,
            ((max - min) / panel.grid.height) * SHORTEST_PIECE_PX,
          ),
          lineStyle: { color: panel.color, width: 2 },
          markArea,
          markLine: {
            silent: true,
            symbol: "none" as const,
            data: [
              ...boundaries,
              // The prescribed cap: a stretch spent above it is then visible
              // in the shape of the line, not only in prose. Its value is in
              // the row above the panel, not on the line (#1285).
              ...(panel.key === "heart_rate" && hrCeiling != null
                ? [
                    {
                      yAxis: hrCeiling,
                      lineStyle: { type: "dotted" as const, color: INK_COLOR },
                      label: { show: false },
                    },
                  ]
                : []),
            ],
          },
        };
        return [...thin, thick];
      }),
    ],
  } as EChartsOption;
}

/**
 * What a scene means for this run's purpose (#1315): the same walk break is
 * 許容 on an aerobic long run and 懸念 on a goal-pace rehearsal. The report's
 * reason is the tooltip. Nothing is shown for a report older than #1314 — a
 * verdict is never invented on the page.
 */
function PolicyBadge({
  moment,
  purpose,
}: {
  moment: RunMoment;
  purpose: RunPurpose | null;
}): JSX.Element | null {
  const policy = moment.policy;
  const badge = policy != null ? POLICY_BADGES[policy.verdict] : undefined;
  // A neutral scene was not judged, and nearly every scene is neutral: a tag
  // saying so on each line hid the one that does say something (#1766).
  if (policy == null || badge == null || policy.verdict === "neutral") {
    return null;
  }
  return (
    <span
      className="mr-2 align-[1px]"
      title={policyTitle(moment, purpose) ?? undefined}
      data-verdict={policy.verdict}
    >
      <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
    </span>
  );
}

/** How each verdict reads in the badge's tooltip. */
const VERDICT_WORDS: Record<RunMomentVerdict, string> = {
  concern: "懸念",
  acceptable: "許容",
  neutral: "参考（判定の対象外）",
};

/**
 * "歩き：ロング（有酸素）では許容" -- the badge's tooltip, in the page's
 * language (#1326). The report's `reason` is an English key sentence for
 * tools; the reader needs the scene, the purpose it was judged against and
 * the verdict. A neutral scene is not judged, so it names no purpose.
 */
export function policyTitle(
  moment: RunMoment,
  purpose: RunPurpose | null,
): string | null {
  const policy = moment.policy;
  if (policy == null) {
    return null;
  }
  const kind = KIND_LABELS[moment.kind] ?? moment.kind;
  const verdict = VERDICT_WORDS[policy.verdict];
  const purposeName =
    purpose != null && purpose.id !== "unknown" ? purpose.label_ja : "";
  if (policy.verdict === "neutral" || purposeName === "") {
    return `${kind}：${verdict}`;
  }
  return `${kind}：${purposeName}では${verdict}`;
}

/** The report's own label for a scene, else the name of its kind. */
function sceneName(moment: RunMoment): string {
  return moment.label_ja || KIND_LABELS[moment.kind] || moment.kind;
}

/** What the two line weights are, and the axis when it is not distance. */
export function flowNote(flow: RunFlowData, hasSeries: boolean): string {
  const unit = flow.axis === "time" ? "区間" : "1km";
  const weights = hasSeries
    ? `太線は${unit}ごと、細線は実測`
    : `${unit}ごとの平均`;
  return flow.axis === "time" ? `${weights}。横軸は経過時間` : weights;
}

/**
 * ランの流れ (#1252, #1269, #1766): the shape of the run, then its scenes in
 * one line each, then the rows behind the chart (`children`).
 *
 * The scenes are deterministic (`report.moments`) and so is what the chart
 * draws (`report.flow`); the sentences are the coach's (`run_note.timeline`),
 * joined on the moment id.
 *
 * On a structured session the scenes are also numbered bands on the chart,
 * because "1本目" has no place on the axis the reader could look up. On a
 * plain run the scene's own label is that place ("1–13 km"), so the chart is
 * left to the lines.
 *
 * The component holds no rule about which splits are real: the report decided
 * that once, for every series and for the table below, so a fragment cannot be
 * dropped from the pace line while still moving the heart-rate line.
 */
export default function RunFlow({
  id,
  flow,
  moments,
  timeline,
  hrCeiling,
  purpose = null,
  series = null,
  metrics = DEFAULT_FLOW_METRICS,
  toolbar,
  notice,
  children,
}: {
  id?: string;
  flow: RunFlowData | null;
  moments: RunMoment[];
  timeline: RunNoteTimelineItem[];
  hrCeiling: number | null;
  /** What the run was for: names the purpose in each badge's tooltip. */
  purpose?: RunPurpose | null;
  /** The readings behind the steps; the steps stand alone without them. */
  series?: TimeSeriesResponse | null;
  /** The panels to draw, as `FLOW_METRICS` keys. */
  metrics?: string[];
  /** The metric toggles, above the chart. */
  toolbar?: ReactNode;
  /** Shown under the chart, e.g. when the readings could not be loaded. */
  notice?: ReactNode;
  /** The per-kilometre (or per-step) record, right under the scenes. */
  children?: ReactNode;
}): JSX.Element | null {
  const drawable = flow != null && flow.segments.length > 0;
  const numbered = (flow?.steps.length ?? 0) > 1;
  const chart = useMemo(() => {
    if (flow == null || flow.segments.length === 0) {
      return null;
    }
    // A metric nobody recorded gets a line of words, not an empty panel with
    // made-up ticks; one still loading keeps its panel.
    const missing = FLOW_METRICS.filter(
      ({ key }) => metrics.includes(key) && isUnrecorded(flow, key, series),
    );
    const drawn = FLOW_METRICS.filter(
      (metric) => metrics.includes(metric.key) && !missing.includes(metric),
    ).map(({ key }) => key);
    const bands = numbered ? moments : [];
    return {
      missing: missing.map(({ label }) => label),
      option: runFlowOption(flow, bands, hrCeiling, { series, metrics: drawn }),
      height: flowLayout(drawn, {
        captions: sceneBands(flow, bands).length > 0,
        elevation: rawPoints(flow, series, "elevation").length > 0,
      }).height,
    };
  }, [flow, numbered, moments, hrCeiling, series, metrics]);
  if (!drawable && moments.length === 0 && children == null) {
    return null;
  }
  const textOf = new Map(timeline.map((item) => [item.moment_id, item.text]));
  // Without one sentence or judgement the list would only repeat the names
  // the table below gives (#1833).
  const listed = moments.some(
    ({ id: momentId, policy }) =>
      (textOf.get(momentId) ?? "") !== "" ||
      (policy != null && policy.verdict !== "neutral"),
  );
  const hasSeries = (series?.timestamps.length ?? 0) > 0;

  return (
    <SectionBlock
      id={id}
      title="ランの流れ"
      stacked
      note={drawable && flow != null ? flowNote(flow, hasSeries) : undefined}
    >
      {chart != null && (
        <>
          {toolbar}
          <EChart
            option={chart.option}
            ariaLabel="ペース・心拍・高低差の推移"
            height={chart.height}
          />
        </>
      )}
      {chart != null && chart.missing.length > 0 && (
        <p className="mt-1 text-[13px] text-ink-muted">
          {chart.missing.join("・")}は、このランでは記録されていません。
        </p>
      )}
      {notice}
      {/* The numbers on the chart still need their names. */}
      {!listed && numbered && moments.length > 0 && (
        <p
          data-testid="scene-legend"
          className="mt-4 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[13px] text-ink-muted"
        >
          {moments.map((moment, index) => (
            <span key={moment.id}>
              {SCENE_MARKERS[index] ?? index + 1} {sceneName(moment)}
            </span>
          ))}
        </p>
      )}
      {listed && (
        <ol className="mt-4 flex flex-col gap-3 md:gap-2">
          {moments.map((moment, index) => (
            <li
              key={moment.id}
              className="grid grid-cols-[minmax(0,1fr)] items-baseline gap-x-3 md:grid-cols-[8rem_minmax(0,1fr)]"
            >
              {/* The label the report wrote: "3–5 km", "13・19・21 km 付近",
                  "本編 0.9–5.9 km", "1本目". The page does not re-derive it —
                  a lap number is not a kilometre (#1268). It wraps inside its
                  column (#1326). */}
              <span className="min-w-0 font-mono text-[13px] text-ink-muted [overflow-wrap:anywhere]">
                {numbered && (
                  <span aria-hidden="true" className="mr-1.5">
                    {SCENE_MARKERS[index] ?? index + 1}
                  </span>
                )}
                <span data-testid="scene-label">
                  {sceneName(moment)}
                </span>
              </span>
              {/* Empty when the coach wrote nothing about this scene: the
                  label beside it already names the scene, and repeating that
                  name as the sentence read as a note that said nothing — ⑤
                  showed "クールダウン" twice on the threshold session
                  (#1277). */}
              <span className="min-w-0 text-[15px] leading-[1.7] text-ink-soft">
                <PolicyBadge moment={moment} purpose={purpose} />
                {textOf.get(moment.id) ?? ""}
              </span>
            </li>
          ))}
        </ol>
      )}
      {children}
    </SectionBlock>
  );
}
