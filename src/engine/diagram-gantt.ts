/**
 * diagram-gantt.ts — Gantt-chart parser + layout + painter (a "second engine").
 *
 * Tasks carry start/end as DAY OFFSETS from the project start; the parser resolves
 * Mermaid dates / `30d` durations / `after <id>` deps into offsets. Rendered as a
 * date axis + section header bands + task bars (rounded rects; diamonds for
 * milestones), coloured by status (done/active/crit). Native shapes, not an image.
 *
 * Pure logic (R2): no DOM / Tauri. Dates via Date.UTC (deterministic, TZ-free).
 */

import { BUILTIN_GANTT, ganttStatusKey, STATUS_LEGEND, type GanttColors } from "./series-colors";
import { DiagramSpecSchema, type DiagramSpec } from "./schema";
import { type ThemeConfig, bareTextColor } from "./theme";
import { chartLayoutSize, estTextWidth, type DrawTarget } from "./draw-target";
import { textRoom } from "./figure-text";
import { SLIDE_W, SLIDE_H } from "./layout-engine";
import { dateToDay } from "./roadmap-dates";

// ── date helpers (deterministic, timezone-independent) ──
function dayToISO(day: number): string {
  const d = new Date(day * 86400000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}
function offsetToMD(startDate: string, offset: number): string {
  const base = dateToDay(startDate);
  if (base === null) return String(offset);
  const d = new Date((base + offset) * 86400000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}

// ── parser ──
const GANTT_STATUS = new Set(["done", "active", "crit", "milestone"]);

/** Parse a Mermaid `gantt` into a DiagramSpec (type "gantt"). Resolves dates,
 *  `Nd`/`Nw` durations and `after <id>` deps into day offsets from the earliest. */
export function parseMermaidGantt(lines: string[]): DiagramSpec | null {
  let title: string | undefined;
  let section = "";
  const raw: Array<{ name: string; section: string; status: string; startAbs: number; endAbs: number }> = [];
  const idEnd = new Map<string, number>();
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line.startsWith("%%")) continue;
    const t = line.match(/^title\s+(.+)$/i);
    if (t) { title = t[1].trim(); continue; }
    if (/^(dateFormat|axisFormat|excludes|todayMarker|tickInterval|weekday)\b/i.test(line)) continue;
    const sec = line.match(/^section\s+(.+)$/i);
    if (sec) { section = sec[1].trim(); continue; }
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const name = line.slice(0, colon).trim();
    const def = line.slice(colon + 1).trim();
    if (!name || !def) continue;

    const parts = def.split(",").map((s) => s.trim()).filter(Boolean);
    let status = "";
    let id = "";
    let startAbs: number | null = null;
    let dur: number | null = null;
    const dates: number[] = [];
    for (const p of parts) {
      const lp = p.toLowerCase();
      if (GANTT_STATUS.has(lp)) { status = status ? `${status} ${lp}` : lp; continue; }
      const after = p.match(/^after\s+(\w+)$/i);
      if (after) { const e = idEnd.get(after[1]); if (e !== undefined) startAbs = e; continue; }
      const dm = p.match(/^(\d+)\s*([dwh])$/i);
      if (dm) { const n = +dm[1]; dur = dm[2].toLowerCase() === "w" ? n * 7 : dm[2].toLowerCase() === "h" ? Math.max(1, Math.round(n / 24)) : n; continue; }
      const d = dateToDay(p);
      if (d !== null) { dates.push(d); continue; }
      if (/^\w+$/.test(p) && !id) id = p;
    }
    if (dates.length >= 1 && startAbs === null) startAbs = dates[0];
    if (startAbs === null) startAbs = raw.length ? raw[raw.length - 1].endAbs : 0;
    const endAbs = dates.length >= 2 ? dates[1] : startAbs + (dur ?? 1);
    raw.push({ name, section, status, startAbs, endAbs });
    if (id) idEnd.set(id, endAbs);
  }
  if (raw.length === 0) return null;
  const minDay = Math.min(...raw.map((t) => t.startAbs));
  const tasks = raw.map((t) => ({ name: t.name, section: t.section, start: t.startAbs - minDay, end: t.endAbs - minDay, status: t.status }));
  const r = DiagramSpecSchema.safeParse({ type: "gantt", direction: "TB", title, nodes: [], edges: [], gantt: { startDate: dayToISO(minDay), tasks } });
  return r.success ? r.data : null;
}

/** DiagramSpec(gantt) → Mermaid `gantt` text. Offsets become explicit dates +
 *  `Nd` durations (so the spec — and thus the chart — round-trips losslessly). */
export function ganttSpecToMermaid(spec: DiagramSpec): string {
  const g = spec.gantt;
  let s = "gantt\n";
  if (spec.title) s += `  title ${spec.title}\n`;
  s += `  dateFormat YYYY-MM-DD\n`;
  const base = dateToDay(g?.startDate ?? "");
  let section: string | null = null;
  for (const t of g?.tasks ?? []) {
    if (t.section !== section) { section = t.section; if (section) s += `  section ${section}\n`; }
    const startISO = base === null ? "" : dayToISO(base + t.start);
    const tags = t.status ? `${t.status.split(/\s+/).join(", ")}, ` : "";
    s += `    ${t.name} : ${tags}${startISO}, ${t.end - t.start}d\n`; // exact (0d milestones round-trip)
  }
  return s;
}

// ── layout + paint ──
export interface GanttLayout {
  axisY: number;
  axisX0: number;
  axisX1: number;
  ticks: { x: number; label: string }[];
  /** A band's name on a row of its own, or (w given) in a column left of its tasks. */
  sections: { y: number; h: number; label: string; w?: number }[];
  bars: { x: number; y: number; w: number; h: number; rowY: number; rowH: number; label: string; color: string; milestone: boolean; days: number }[];
  legend: { color: string; label: string }[];
  legendY: number;
  /** Legend items one below the other from here, to the right of the bars; absent = side by side below them. */
  legendX?: number;
  /** Where the task names start. */
  labelX: number;
  labelColW: number;
  legendPitch: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
}

// Pick a "nice" tick interval (days) giving at most `most` ticks across the span.
function niceInterval(maxDay: number, most: number): number {
  for (const c of [1, 2, 3, 7, 14, 30, 60, 90, 180]) if (maxDay / c <= most) return c;
  return 365;
}

/** In a region: the narrowest bar area, and the lowest row (inches). */
const MIN_CHART_W = 1.6;
const MIN_ROW_H = 0.25;
/** The legend beside the bars: its width, and the height of an item. */
const LEGEND_COL_W = 0.95;
const LEGEND_ROW_H = 0.26;

/** @param region the region the chart will be fitted into (inches): laid out for that size, so its text is readable
 *    there (figure-text). Omitted → the full-slide layout. */
export function computeGanttLayout(spec: DiagramSpec, contentTop: number, colors: GanttColors = BUILTIN_GANTT, region?: { w: number; h: number }): GanttLayout {
  const g = spec.gantt;
  const tasks = g?.tasks ?? [];
  let lastSec: string | null = null;
  let nHeads = 0; // a section header row precedes each section's tasks
  for (const t of tasks) if (t.section !== lastSec) { nHeads++; lastSec = t.section; }

  // status legend — only the statuses actually used (computed early for block height)
  const used = new Set<keyof GanttColors>();
  for (const t of tasks) {
    if (t.status.includes("milestone")) continue;
    used.add(ganttStatusKey(t.status));
  }
  const legend = STATUS_LEGEND.filter((l) => used.has(l.key)).map(({ key, label }) => ({ label, color: colors[key] }));

  // the width, and the row height: a region gives both (the names' column only as wide as its names)
  const labelColW = region ? Math.min(2.0, Math.max(0.6, ...tasks.map((t) => estTextWidth(t.name, 9) / 72 + 0.1))) : 2.0;
  const legendPitch = region ? 0.85 : 1.5;
  const room = region && textRoom(region);
  const full = region && computeGanttLayout(spec, contentTop, colors).bbox;
  /** `side`: section names and legend beside the bars instead of on rows of their own, for a wide, low region. */
  const frame = (side: boolean) => {
    const names = tasks.map((t) => t.section).filter(Boolean);
    const sectionW = side && names.length ? Math.min(1.6, Math.max(...names.map((n) => estTextWidth(n, 11) / 72)) + 0.2) : 0;
    const legendW = side && legend.length ? LEGEND_COL_W : 0;
    const nRows = tasks.length + (side ? 0 : nHeads);
    const chrome = legend.length && !side ? 1.19 : 0.89; // the bounds' height without the rows
    const minH = Math.max(chrome + nRows * MIN_ROW_H, side ? 0.7 + legend.length * LEGEND_ROW_H : 0);
    const size = room && full && chartLayoutSize(room, {
      w: Math.max(labelColW + 0.9 + MIN_CHART_W + sectionW + legendW, side ? 0 : 0.4 + legend.length * legendPitch), h: minH,
    }, full);
    return { side, sectionW, legendW, nRows, chrome, size };
  };
  const rowsFrame = frame(false);
  const sideFrame = region && frame(true);
  // both are laid out for the same room, so the narrower one is drawn larger
  const { side, sectionW, legendW, nRows, chrome, size } = sideFrame?.size && sideFrame.size.w < rowsFrame.size!.w - 0.01 ? sideFrame : rowsFrame;
  const right = (size ? 0.1 + size.w : SLIDE_W - 0.2);
  const rowH = Math.max(MIN_ROW_H, Math.min(0.42, (size ? size.h - chrome : SLIDE_H - contentTop - 1.2) / Math.max(nRows, 1)));
  const labelX = 0.3 + sectionW;
  const chartX0 = labelX + labelColW + 0.1;
  const chartX1 = right - legendW - (size ? 0.4 : 0.2); // in a region, room for the "30日" after the last bar
  const chartW = chartX1 - chartX0;
  const maxDay = Math.max(1, ...tasks.map((t) => t.end));
  const interval = niceInterval(maxDay, size ? Math.max(2, Math.min(8, Math.floor(chartW / 0.5))) : 8);
  const chartMaxDay = Math.ceil(maxDay / interval) * interval; // round up so the last tick aligns with the edge
  const dayToX = (d: number) => chartX0 + (d / chartMaxDay) * chartW;

  // Centre the whole block vertically so the date axis at the TOP clears the
  // slide's title/subtitle (top-aligning put the date labels over the header).
  const blockH = 0.6 + nRows * rowH + (legend.length && !side ? 0.5 : 0.15);
  const avail = SLIDE_H - contentTop - 0.3;
  const top = blockH < avail ? contentTop + (avail - blockH) / 2 : contentTop;
  const axisY = top + 0.15;
  const rowsTop = axisY + 0.45;

  const ticks: GanttLayout["ticks"] = [];
  for (let d = 0; d <= chartMaxDay; d += interval) ticks.push({ x: dayToX(d), label: offsetToMD(g?.startDate ?? "", d) });

  const sections: GanttLayout["sections"] = [];
  const bars: GanttLayout["bars"] = [];
  let row = 0;
  lastSec = null;
  for (const t of tasks) {
    if (t.section !== lastSec) {
      if (t.section) sections.push({ y: rowsTop + row * rowH, h: rowH, label: t.section, ...(side ? { w: sectionW } : {}) });
      if (!side) row++;
      lastSec = t.section;
    }
    const rowY = rowsTop + row * rowH;
    const x = dayToX(t.start);
    const w = Math.max(0.08, dayToX(t.end) - x);
    bars.push({
      x, y: rowY + rowH * 0.18, w, h: rowH * 0.64, rowY, rowH,
      label: t.name, color: colors[ganttStatusKey(t.status)], milestone: t.status.includes("milestone"), days: t.end - t.start,
    });
    row++;
  }

  const rowsEnd = rowsTop + nRows * rowH;
  const legendY = side ? rowsTop : rowsEnd + 0.14;

  return {
    axisY, axisX0: chartX0, axisX1: chartX1, ticks, sections, bars, legend, legendY, labelX, labelColW, legendPitch,
    ...(side ? { legendX: right - legendW + 0.05 } : {}),
    bbox: {
      minX: 0.1, minY: top - 0.05, maxX: right,
      maxY: side ? Math.max(rowsEnd + 0.24, legendY + legend.length * LEGEND_ROW_H) : legendY + (legend.length ? 0.4 : 0.1),
    },
  };
}

const DAYS_GAP = 0.06; // between a bar and its "20日"
const daysText = (b: GanttLayout["bars"][number]) => `${b.days}日`;

/** The parts of the dashed line at `x` that run through no words: it stops at the "20日" beside a bar and ends above a
 *  legend below the rows. */
function gridSpans(lay: GanttLayout, x: number, from: number): [number, number][] {
  const spans: [number, number][] = [];
  let y = from;
  for (const b of lay.bars) {
    const left = b.x + b.w + DAYS_GAP;
    const right = left + (estTextWidth(daysText(b), 9) / 72) * 1.15; // the reader's font may be wider
    if (b.milestone || x < left - 0.04 || x > right + 0.04) continue;
    if (b.y > y) spans.push([y, b.y]);
    y = b.y + b.h;
  }
  const end = lay.legend.length && lay.legendX === undefined ? lay.legendY : lay.bbox.maxY - 0.05;
  return end > y ? [...spans, [y, end]] : spans;
}

export function paintGantt(dt: DrawTarget, lay: GanttLayout, theme: ThemeConfig): void {
  const fonts = theme.fonts;
  const accent = theme.palette.accent;
  const grid = theme.diagram_style.edge_color;
  const ink = bareTextColor(theme); // bare text on the slide bg (contrast-derived)

  // date axis: a solid baseline + tick marks + dark labels; faint gridlines down
  const baseY = lay.axisY + 0.3;
  dt.line({ x: lay.axisX0, y: baseY }, { x: lay.axisX1, y: baseY }, { color: ink, width: 1, arrow: false });
  for (const tk of lay.ticks) {
    for (const [y0, y1] of gridSpans(lay, tk.x, baseY)) dt.line({ x: tk.x, y: y0 }, { x: tk.x, y: y1 }, { color: grid, width: 0.5, dash: true, arrow: false });
    dt.line({ x: tk.x, y: baseY }, { x: tk.x, y: baseY + 0.06 }, { color: ink, width: 1, arrow: false });
    dt.text([{ text: tk.label, fontSize: 9, fontFace: fonts.body, color: ink, bold: false }],
      { x: tk.x - 0.4, y: lay.axisY - 0.02, w: 0.8, h: 0.24 }, { align: "center", valign: "middle", shrink: true });
  }

  // section headers: a dark bold name + a thin accent underline (light, not a heavy band)
  for (const s of lay.sections) {
    dt.beginGroup();
    dt.text([{ text: s.label, fontSize: 11, fontFace: fonts.heading, color: ink, bold: true }],
      { x: 0.3, y: s.y - (s.w ? 0 : 0.03), w: s.w ? s.w - 0.1 : Math.min(4, lay.axisX1 - 0.3), h: s.h }, { align: "left", valign: "middle", shrink: true });
    const lineY = s.w ? s.y : s.y + s.h - 0.02; // over its first task, or under the name and clear of it
    dt.line({ x: 0.3, y: lineY }, { x: lay.axisX1, y: lineY }, { color: accent, width: 1.25, arrow: false });
    dt.endGroup();
  }

  // task name + bar (or milestone diamond), grouped per task
  for (const b of lay.bars) {
    dt.beginGroup();
    dt.text([{ text: b.label, fontSize: 9, fontFace: fonts.body, color: ink, bold: false }],
      { x: lay.labelX, y: b.rowY, w: lay.labelColW, h: b.rowH }, { align: "left", valign: "middle", shrink: true });
    if (b.milestone) {
      const m = Math.min(b.rowH * 0.7, 0.24);
      dt.shape("diamond", { x: b.x - m / 2, y: b.rowY + b.rowH / 2 - m / 2, w: m, h: m }, { fill: b.color, line: { color: b.color, width: 0 } });
    } else {
      dt.shape("rounded_rect", { x: b.x, y: b.y, w: b.w, h: b.h }, { fill: b.color, line: { color: b.color, width: 0 }, rectRadius: Math.min(b.h / 2, 0.08) });
      // duration label just to the right of the bar
      dt.text([{ text: daysText(b), fontSize: 9, fontFace: fonts.body, color: ink, bold: false }],
        { x: b.x + b.w + DAYS_GAP, y: b.rowY, w: 0.7, h: b.rowH }, { align: "left", valign: "middle", shrink: true });
    }
    dt.endGroup();
  }

  // status legend (only the statuses used)
  lay.legend.forEach((lg, i) => {
    const lx = lay.legendX ?? 0.3 + i * lay.legendPitch;
    const ly = lay.legendY + (lay.legendX === undefined ? 0 : i * LEGEND_ROW_H);
    dt.beginGroup();
    dt.shape("rect", { x: lx, y: ly + 0.05, w: 0.18, h: 0.18 }, { fill: lg.color, line: { color: lg.color, width: 0 } });
    dt.text([{ text: lg.label, fontSize: 9, fontFace: fonts.body, color: ink, bold: false }],
      { x: lx + 0.26, y: ly, w: lay.legendPitch - 0.3, h: 0.28 }, { align: "left", valign: "middle", shrink: true });
    dt.endGroup();
  });
}
