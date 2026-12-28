/**
 * xychart-marks-paint.ts — #1126: draws the marks of xychart-marks. `paintOverlay` is what lies over a chart in both
 * forms (shapes, and the drawing inside a native chart); the target marks and the names at the line ends are data and
 * labels of the native chart, so they are painted only for the shapes. Pure logic (R2).
 */
import type { DrawTarget, TextOpts } from "./draw-target";
import { contrastRatio } from "./layout-block-paint";
import { dimColor } from "./series-colors";
import { type ThemeConfig, bareTextColor } from "./theme";
import { GROWTH_PT, MARK_PT, type XyMarks } from "./xychart-marks";

const run = (text: string, fontSize: number, color: string, fontFace: string, bold = false) => ({ text, fontSize, fontFace, color, bold });
const TIGHT: TextOpts = { align: "left", valign: "middle", tight: true };

export const pageColor = (theme: ThemeConfig) => theme.diagram_style.slide_bg ?? "#FFFFFF";

/** A line's own colour for its name, where it can be read as text; the text colour otherwise. */
export function endColor(color: string, dim: boolean | undefined, theme: ThemeConfig): string {
  const ink = bareTextColor(theme);
  const page = pageColor(theme);
  return dim || contrastRatio(color, page) < 4.5 ? ink : color;
}

export function paintTargets(dt: DrawTarget, marks: XyMarks, theme: ThemeConfig): void {
  const ink = bareTextColor(theme);
  for (const { dim, gap, ...box } of marks.targets) {
    const color = dim ? dimColor(ink, theme) : ink;
    if (gap) dt.shape("rect", gap, { fill: pageColor(theme), line: { color: pageColor(theme), width: 0 } });
    dt.shape("rect", box, { fill: color, line: { color, width: 0 } });
  }
}

export function paintEnds(dt: DrawTarget, marks: XyMarks, theme: ThemeConfig): void {
  for (const e of marks.ends) dt.text([run(e.text, MARK_PT, endColor(e.color, e.dim, theme), theme.fonts.body, !e.dim)], { x: e.x, y: e.y, w: e.w, h: e.h }, TIGHT);
}

export function paintOverlay(dt: DrawTarget, marks: XyMarks, theme: ThemeConfig): void {
  const ink = bareTextColor(theme);
  const panel = theme.figure?.surface ?? { fill: "#F1F5F9", ink: "#0F172A", accent: "#0F172A" };
  const font = theme.fonts.body;
  for (const l of marks.lines) {
    dt.line(l.from, l.to, { color: ink, width: 1.25, dash: true, arrow: false });
    if (l.label) dt.text([run(l.label.text, MARK_PT, ink, font, true)], { x: l.label.x, y: l.label.y, w: l.label.w, h: l.label.h }, TIGHT);
  }
  if (marks.growth) {
    const { from, to, pill } = marks.growth;
    dt.line(from, to, { color: ink, width: 1.25, arrow: true });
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
