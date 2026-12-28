/**
 * pptx-native-user-shapes.ts — #1126: shapes that belong to a native chart (`c:userShapes`), as when a shape is
 * inserted while the chart is selected in PowerPoint: they move and scale with the chart. The painter of the marks
 * (xychart-marks-paint) draws into this target, so both forms get the same shapes at the same places.
 *
 * Positions are shares of the chart's frame. Pure logic (R2).
 */
import type { Box, DrawTarget, TextOpts, TextRun } from "./draw-target";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const EMU = 12700; // per point

interface Shape { box: Box; geom: string; fill: string | null; opacity?: number; line: string; name: string; text?: { runs: TextRun[]; align: TextOpts["align"] } }

export class UserShapesTarget implements DrawTarget {
  private readonly items: (Shape | string)[] = [];
  private count = 0;

  /** @param frame the chart's frame in the layout's inches; @param scale how much larger than that it is drawn. */
  private readonly frame: Box;
  private readonly scale: number;
  private readonly names: { line: string; shape: string; text: string };

  constructor(frame: Box, scale: number, names: { line: string; shape: string; text: string }) {
    this.frame = frame;
    this.scale = scale;
    this.names = names;
  }

  background(): void {}
  beginGroup(): void {}
  endGroup(): void {}
  wedge(): void { throw new Error("chart drawing: no wedges"); }

  private outline(color: string | undefined, width: number, extra = ""): string {
    return color && width > 0 ? `<a:ln w="${Math.round(width * this.scale * EMU)}"><a:solidFill><a:srgbClr val="${color.replace("#", "")}"/></a:solidFill>${extra}</a:ln>` : "<a:ln><a:noFill/></a:ln>";
  }

  /** `x` / `y` as the format wants them: 0 to 1 of the frame. */
  private anchor(b: Box, body: string): string {
    const share = (v: number, from: number, size: number) => Math.min(1, Math.max(0, (v - from) / size)).toFixed(5);
    const at = (x: number, y: number) => `<cdr:x>${share(x, this.frame.x, this.frame.w)}</cdr:x><cdr:y>${share(y, this.frame.y, this.frame.h)}</cdr:y>`;
    return `<cdr:relSizeAnchor xmlns:cdr="http://schemas.openxmlformats.org/drawingml/2006/chartDrawing"><cdr:from>${at(b.x, b.y)}</cdr:from><cdr:to>${at(b.x + b.w, b.y + b.h)}</cdr:to>${body}</cdr:relSizeAnchor>`;
  }
  /** Position and size in EMU, for readers that do not work them out from the anchor. */
  private xfrm(b: Box, flip = ""): string {
    const emu = (v: number) => Math.round(v * this.scale * 914400);
    return `<a:xfrm${flip}><a:off x="${emu(b.x - this.frame.x)}" y="${emu(b.y - this.frame.y)}"/><a:ext cx="${emu(b.w)}" cy="${emu(b.h)}"/></a:xfrm>`;
  }

  shape(kind: Parameters<DrawTarget["shape"]>[0], box: Box, opts: Parameters<DrawTarget["shape"]>[2]): void {
    const round = kind === "rounded_rect" ? Math.round((Math.min(0.5, (opts.rectRadius ?? 0) / Math.min(box.w, box.h))) * 100000) : 0;
    const geom = round ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${round}"/></a:avLst></a:prstGeom>` : '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
    this.items.push({ box, geom, fill: opts.fill, opacity: opts.opacity, line: this.outline(opts.line?.color, opts.line?.width ?? 0), name: this.names.shape });
  }

  line(from: { x: number; y: number }, to: { x: number; y: number }, opts: Parameters<DrawTarget["line"]>[2]): void {
    const box = { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), w: Math.abs(from.x - to.x), h: Math.abs(from.y - to.y) };
    const flip = (to.x < from.x ? ' flipH="1"' : "") + (to.y < from.y ? ' flipV="1"' : "");
    const ln = this.outline(opts.color, opts.width, (opts.dash ? '<a:prstDash val="dash"/>' : "") + (opts.arrow ? `<a:tailEnd type="triangle"${opts.bigArrow ? ' w="lg" len="lg"' : ""}/>` : ""));
    this.items.push(this.anchor(box, `<cdr:cxnSp macro=""><cdr:nvCxnSpPr><cdr:cNvPr id="${this.id()}" name="${esc(this.names.line)}"/><cdr:cNvCxnSpPr/></cdr:nvCxnSpPr>`
      + `<cdr:spPr>${this.xfrm(box, flip)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom>${ln}</cdr:spPr></cdr:cxnSp>`));
  }

  /** A text painted in the box of the shape before it is that shape's text. */
  text(runs: TextRun[], box: Box, opts: TextOpts): void {
    const last = this.items[this.items.length - 1];
    const text = { runs, align: opts.align };
    if (typeof last === "object" && !last.text && last.box.x === box.x && last.box.y === box.y && last.box.w === box.w) last.text = text;
    else this.items.push({ box, geom: '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>', fill: null, line: "", name: this.names.text, text });
  }

  private id = () => ++this.count + 1;

  private shapeXml(s: Shape): string {
    const paint = (c: string, opacity = 1) => `<a:solidFill><a:srgbClr val="${c.replace("#", "")}"${opacity < 1 ? `><a:alpha val="${Math.round(opacity * 100000)}"/></a:srgbClr>` : "/>"}</a:solidFill>`;
    const algn = { left: "l", center: "ctr", right: "r" };
    const paras = s.text?.runs.map((r) => `<a:p><a:pPr algn="${algn[s.text!.align]}"/><a:r><a:rPr lang="ja-JP" sz="${Math.round(r.fontSize * this.scale * 2) * 50}" b="${r.bold ? 1 : 0}">${paint(r.color)}`
      + `<a:latin typeface="${esc(r.fontFace)}"/><a:ea typeface="${esc(r.fontFace)}"/></a:rPr><a:t>${esc(r.text)}</a:t></a:r></a:p>`).join("");
    return this.anchor(s.box, `<cdr:sp macro="" textlink=""><cdr:nvSpPr><cdr:cNvPr id="${this.id()}" name="${esc(s.name)}"/><cdr:cNvSpPr${s.fill === null ? ' txBox="1"' : ""}/></cdr:nvSpPr>`
      + `<cdr:spPr>${this.xfrm(s.box)}${s.geom}${s.fill === null ? "<a:noFill/>" : paint(s.fill, s.opacity)}${s.line}</cdr:spPr>`
      + (paras ? `<cdr:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"/><a:lstStyle/>${paras}</cdr:txBody>` : "") + "</cdr:sp>");
  }

  /** The drawing part; null when nothing was drawn. */
  xml(): string | null {
    if (this.items.length === 0) return null;
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<c:userShapes xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">`
      + `${this.items.map((i) => (typeof i === "string" ? i : this.shapeXml(i))).join("")}</c:userShapes>`;
  }
}
