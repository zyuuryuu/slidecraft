/**
 * xychart-marks-paint.ts — #1126: draws the marks of xychart-marks. `paintOverlay` is what lies over a chart in both
 * forms (shapes, and the drawing inside a native chart); the target marks and the names at the line ends are data and
 * labels of the native chart, so they are painted only for the shapes. Pure logic (R2).
 */
import type { DrawTarget, TextOpts } from "./draw-target";
import { contrastRatio } from "./layout-block-paint";
import { mix } from "./table-ooxml";
import { dimColor } from "./series-colors";
import { type ThemeConfig, bareTextColor } from "./theme";
import { GROWTH_PT, MARK_PT, type XyMarks } from "./xychart-marks";
import { CELL_PT, type TableMarks } from "./xychart-table";
import { GROUP_PT } from "./xychart-groups";

const run = (text: string, fontSize: number, color: string, fontFace: string, bold = false) => ({ text, fontSize, fontFace, color, bold });
const TIGHT: TextOpts = { align: "left", valign: "middle", tight: true };

export const pageColor = (theme: ThemeConfig) => theme.diagram_style.slide_bg ?? "#FFFFFF";

/** Contrast of small text in a line's colour. The same number reads weaker on a dark page. */
const readable = (page: string) => (contrastRatio("#FFFFFF", page) > contrastRatio("#000000", page) ? 10 : 7);

/** The colour of a line's name and numbers: its own, moved toward the text colour as far as small text needs. Out of
 *  the highlight: the text colour, subdued, so that the highlighted line stays the strongest. */
export function endColor(color: string, dim: boolean | undefined, theme: ThemeConfig): string {
  const ink = bareTextColor(theme);
  const page = pageColor(theme);
  const [from, to, enough] = dim ? [mix(ink.replace(/^#/, ""), page.replace(/^#/, ""), 0.2), ink, 7] : [color.replace(/^#/, ""), ink, readable(page)];
  for (let t = 0; t < 1; t += 0.1) {
    const c = `#${mix(from, to.replace(/^#/, ""), t)}`;
    if (contrastRatio(c, page) >= enough) return c;
  }
  return ink;
}

export function paintTargets(dt: DrawTarget, marks: XyMarks, theme: ThemeConfig): void {
  const ink = bareTextColor(theme);
  for (const { dim, ...box } of marks.targets) {
    const color = dim ? dimColor(ink, theme) : ink;
    dt.shape("rect", box, { fill: color, line: { color, width: 0 } });
  }
}

export function paintEnds(dt: DrawTarget, marks: XyMarks, theme: ThemeConfig): void {
  for (const e of marks.ends) dt.text([run(e.text, MARK_PT, endColor(e.color, e.dim, theme), theme.fonts.body, !e.dim)], { x: e.x, y: e.y, w: e.w, h: e.h }, TIGHT);
}

/** How much of the highlight's colour lies over a highlighted bar and its cells. */
const BAND = 0.13;

function paintTable(dt: DrawTarget, table: TableMarks, theme: ThemeConfig): void {
  const ink = bareTextColor(theme);
  for (const b of table.bands) dt.shape("rect", b.box, { fill: b.color, opacity: BAND });
  const rule = `#${mix(ink.replace(/^#/, ""), pageColor(theme).replace(/^#/, ""), 0.75)}`;
  for (const r of table.rules) dt.line(r.from, r.to, { color: rule, width: 0.75, arrow: false });
  for (const c of table.cells) {
    const color = c.strong ? endColor(c.strong, false, theme) : ink;
    dt.text(c.lines.map((t) => run(t, CELL_PT, color, theme.fonts.body, !!c.strong || !!c.head)), c.box, { ...TIGHT, align: c.align });
  }
}

export function paintOverlay(dt: DrawTarget, marks: XyMarks, theme: ThemeConfig): void {
  const ink = bareTextColor(theme);
  const panel = theme.figure?.surface ?? { fill: "#F1F5F9", ink: "#0F172A", accent: "#0F172A" };
  const font = theme.fonts.body;
  if (marks.table) paintTable(dt, marks.table, theme);
  for (const g of marks.groups) {
    g.pts.slice(1).forEach((q, i) => dt.line(g.pts[i], q, { color: ink, width: 1.25, arrow: false }));
    if (g.lines.length) dt.text(g.lines.map((t) => run(t, GROUP_PT, ink, font, true)), g.box, { ...TIGHT, align: g.align });
  }
  for (const l of marks.lines) {
    dt.line(l.from, l.to, { color: ink, width: 1.25, dash: true, arrow: false });
    if (l.label) dt.text([run(l.label.text, MARK_PT, ink, font, true)], { x: l.label.x, y: l.label.y, w: l.label.w, h: l.label.h }, TIGHT);
  }
  if (marks.growth) {
    const { from, to, pill } = marks.growth;
    dt.line(from, to, { color: ink, width: 2, arrow: true, bigArrow: true });
    const box = { x: pill.x, y: pill.y, w: pill.w, h: pill.h };
    dt.shape("rounded_rect", box, { fill: panel.fill, line: { color: ink, width: 1 }, rectRadius: pill.h / 2 });
    dt.text([run(pill.text, GROWTH_PT, panel.accent, font, true)], box, { ...TIGHT, align: "center" });
  }
  for (const n of marks.notes) {
    dt.line(n.from, n.to, { color: ink, width: 1, arrow: true });
    dt.shape("rect", n.box, { fill: panel.fill, line: { color: panel.fill, width: 0 } });
    dt.text(n.lines.map((t) => run(t, MARK_PT, panel.ink, font)), n.box, { ...TIGHT, align: "center" });
  }
}
