/**
 * xychart-axes-paint.ts — draws the axes of a bar / line chart: gridlines, numbers, lines and names (#1126 a second
 * value axis on the right, #1133 the category axis' name). Pure logic (R2).
 */
import type { Box, DrawTarget } from "./draw-target";
import type { XychartLayout } from "./diagram-xychart";
import { type ThemeConfig, bareTextColor } from "./theme";

/** The names of the value axes, for the shapes and for the drawing inside a native chart. */
export function valueAxisNames(lay: XychartLayout): { text: string; box: Box; align: "left" | "right" }[] {
  const y = lay.headY - 0.26;
  const left = lay.horizontal ? { box: { x: lay.x1 - 1.6, y: lay.yBot + 0.28, w: 1.6, h: 0.22 }, align: "right" as const } : { box: { x: Math.max(lay.bbox.minX, lay.x0 - 0.4), y, w: 1.6, h: 0.22 }, align: "left" as const };
  return [
    ...(lay.ylabel ? [{ text: lay.ylabel, ...left }] : []),
    ...(lay.right?.name ? [{ text: lay.right.name, box: { x: lay.x1 - 1.2, y, w: 1.6, h: 0.22 }, align: "right" as const }] : []),
  ];
}

/** The gridlines, tick labels, axes, axis names and category names. */
export function paintAxes(dt: DrawTarget, lay: XychartLayout, theme: ThemeConfig): void {
  const grid = theme.diagram_style.edge_color;
  const ink = bareTextColor(theme);
  const run = (text: string, fontSize: number) => [{ text, fontSize, fontFace: theme.fonts.body, color: ink, bold: false }];
  const side = lay.horizontal;
  const labelW = Math.min(0.78, lay.x0 - lay.bbox.minX - 0.07);
  for (const tk of lay.yticks) {
    const [from, to] = tk.x === undefined ? [{ x: lay.x0, y: tk.y }, { x: lay.x1, y: tk.y }] : [{ x: tk.x, y: lay.yTop }, { x: tk.x, y: lay.yBot }];
    if (lay.grid) dt.line(from, to, { color: grid, width: 0.5, dash: true, arrow: false });
    if (tk.x === undefined) dt.text(run(tk.label, 9), { x: lay.x0 - labelW - 0.07, y: tk.y - 0.12, w: labelW, h: 0.24 }, { align: "right", valign: "middle", shrink: true });
    else dt.text(run(tk.label, 9), { x: tk.x - 0.4, y: lay.yBot + 0.04, w: 0.8, h: 0.24 }, { align: "center", valign: "middle", shrink: true });
  }
  const names = () => valueAxisNames(lay).forEach((n) => dt.text(run(n.text, 9), n.box, { align: n.align, valign: "middle", shrink: true }));
  if (side) {
    dt.line({ x: side.xBase, y: lay.yTop }, { x: side.xBase, y: lay.yBot }, { color: ink, width: 1, arrow: false });
    if (lay.xlabel) dt.text(run(lay.xlabel, 9), { x: lay.x0 - side.labelW, y: lay.headY - 0.26, w: side.labelW - 0.06, h: 0.22 }, { align: "right", valign: "middle", shrink: true });
    names();
    return;
  }
  if (!lay.noTicks) dt.line({ x: lay.x0, y: lay.yTop }, { x: lay.x0, y: lay.yBot }, { color: ink, width: 1, arrow: false });
  dt.line({ x: lay.x0, y: lay.yBase }, { x: lay.x1, y: lay.yBase }, { color: ink, width: 1, arrow: false });
  names();
  if (lay.xlabel) dt.text(run(lay.xlabel, 9), { x: lay.x0, y: lay.yBot + 0.28 + lay.nameDrop, w: lay.x1 - lay.x0, h: 0.22 }, { align: "center", valign: "middle", shrink: true });
  if (!lay.right) return;
  dt.line({ x: lay.x1, y: lay.yTop }, { x: lay.x1, y: lay.yBot }, { color: ink, width: 1, arrow: false });
  for (const tk of lay.right.ticks) dt.text(run(tk.label, 9), { x: lay.x1 + 0.07, y: tk.y - 0.12, w: 0.5, h: 0.24 }, { align: "left", valign: "middle", shrink: true });
}
