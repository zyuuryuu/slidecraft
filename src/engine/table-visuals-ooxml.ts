/**
 * table-visuals-ooxml.ts — a table with what it draws over its cells, for the PPTX: the native table, then one group of
 * native shapes (ADR-0052). A bar is a rectangle; a rating is a circle with PowerPoint's own "pie" shape in it, whose
 * yellow handle changes how much is filled. Placement and colours come from table-visuals.ts. Pure (R2).
 */
import type { Box } from "./draw-target";
import { tableAlt, tableVisualsAlt, type FigureNamer } from "./figure-alt";
import { BODY_FONT_XML, segmentToRun, type LinkResolver } from "./md-to-ooxml";
import { withLanguages } from "./text-lang";
import type { TableHeaderColors } from "./table-colors";
import type { CellColor } from "./table-highlight";
import type { TableBox } from "./table-layout";
import { solidFillXml, tableXml } from "./table-ooxml";
import { RING_PT, type ShapeLabel, type TableShape, type TableSource } from "./table-visuals";

const EMU = (inches: number) => Math.round(inches * 914400);

const labelXml = ({ text, pt, color, bold }: ShapeLabel): string =>
  `<a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"/><a:lstStyle/>` +
  withLanguages(`<a:p><a:pPr algn="ctr"/>${segmentToRun({ text }, { baseAttrs: [`sz="${Math.round(pt * 100)}"`], bold, fillXml: solidFillXml(color), fontXml: BODY_FONT_XML })}</a:p>`);

function shapeXml(id: number, name: string, geom: string, box: Box, fill: CellColor | null, line?: CellColor, label?: ShapeLabel): string {
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>` +
    `<a:xfrm><a:off x="${EMU(box.x)}" y="${EMU(box.y)}"/><a:ext cx="${EMU(box.w)}" cy="${EMU(box.h)}"/></a:xfrm>${geom}` +
    `${fill ? solidFillXml(fill) : "<a:noFill/>"}<a:ln${line ? ` w="${Math.round(RING_PT * 12700)}">${solidFillXml(line)}` : "><a:noFill/>"}</a:ln></p:spPr>` +
    `<p:txBody>${label ? labelXml(label) : `<a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="ja-JP"/></a:p>`}</p:txBody></p:sp>`;
}

const preset = (prst: string, guides = "") => `<a:prstGeom prst="${prst}">${guides ? `<a:avLst>${guides}</a:avLst>` : "<a:avLst/>"}</a:prstGeom>`;
/** From 12 o'clock, clockwise (angles in 1/60000 degree from 3 o'clock). */
const pie = (quarters: number) => preset("pie", `<a:gd name="adj1" fmla="val 16200000"/><a:gd name="adj2" fmla="val ${((quarters * 90 + 270) % 360) * 60000}"/>`);

function groupXml(id: number, box: Box, inner: string): string {
  const at = `x="${EMU(box.x)}" y="${EMU(box.y)}"`, size = `cx="${EMU(box.w)}" cy="${EMU(box.h)}"`;
  return `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>` +
    `<p:grpSpPr><a:xfrm><a:off ${at}/><a:ext ${size}/><a:chOff ${at}/><a:chExt ${size}/></a:xfrm></p:grpSpPr>${inner}</p:grpSp>`;
}

function unionBox(boxes: readonly Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** The shapes as one group with ids from `id` on. */
export function tableShapesXml(shapes: readonly TableShape[], id: number): { xml: string; next: number } {
  let next = id + 1;
  const inner = shapes.map((s) => {
    if (s.kind === "bar") return shapeXml(next++, "Bar", preset("rect"), s.box, s.color, undefined, s.label);
    const own = next++;
    const ring = shapeXml(next++, "Circle", preset("ellipse"), s.box, s.quarters === 4 ? s.color : s.paper, s.color);
    const part = s.quarters > 0 && s.quarters < 4 ? shapeXml(next++, "Filled part", pie(s.quarters), s.box, s.color) : "";
    return groupXml(own, s.box, ring + part);
  }).join("");
  return { xml: groupXml(id, unionBox(shapes.map((s) => s.box)), inner), next };
}

/** The table at `box` and its drawn shapes, named and described; `next` = the first free shape id. */
export function drawnTableXml(
  table: TableSource, box: TableBox & { x: number; y: number }, id: number, link: LinkResolver, head: TableHeaderColors | undefined,
  theme: Readonly<Record<string, string>> | undefined, named: FigureNamer,
): { xml: string; next: number } {
  const t = tableXml(table, box, id, link, head, theme);
  const xml = named(t.xml, tableAlt(table.rows, table.header));
  if (t.shapes.length === 0) return { xml, next: id + 1 };
  const over = tableShapesXml(t.shapes, id + 1);
  return { xml: xml + named(over.xml, tableVisualsAlt(table.rows, table.header, t.shapes)), next: over.next };
}
