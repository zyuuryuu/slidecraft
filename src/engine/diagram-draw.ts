/**
 * diagram-draw.ts — Node, edge-path, header and label drawing primitives.
 *
 * Pure helpers shared by the diagram painter; they issue DrawTarget commands
 * (see draw-target.ts). Container/bus drawing lives in diagram-zones.ts.
 */

import { type Node, type RelationType, type Cardinality } from "./schema";
import { paintIcon } from "./diagram-icons";
import { normalizeIconName } from "./icon-catalog";
import type { ThemeConfig } from "./theme";
import { SLIDE_W, type NodePosition, type ConnectionPoint } from "./layout-engine";
import {
  scaledFontSize,
  type DrawTarget,
  type Box,
  type LineSpec,
  type EdgeLineOpts,
  type ResolvedStyle,
} from "./draw-target";

/** A UML class node: a box split into name / attributes / methods compartments. */
function paintClassNode(
  t: DrawTarget,
  node: Node,
  pos: NodePosition,
  style: ResolvedStyle,
  theme: ThemeConfig,
  layoutScale: number,
): void {
  const fill = style.fill ?? theme.palette.navy;
  const lineColor = style.border ?? style.font_color;
  const fonts = theme.fonts;
  const fc = style.font_color;
  const nameFs = scaledFontSize(style.font_size, layoutScale);
  const memFs = scaledFontSize(Math.max(style.font_size - 2, 7), layoutScale);
  const attrs = node.attributes ?? [];
  const methods = node.methods ?? [];
  const total = attrs.length + methods.length;

  t.shape("rect", { x: pos.x, y: pos.y, w: pos.w, h: pos.h }, { fill, line: { color: lineColor, width: style.border_width || 1 } });

  const nameH = total > 0 ? Math.min(0.4, pos.h * 0.4) : pos.h;
  t.text(
    [{ text: node.label, fontSize: nameFs, fontFace: fonts.heading, color: fc, bold: true }],
    { x: pos.x, y: pos.y, w: pos.w, h: nameH },
    { align: "center", valign: "middle", shrink: true },
  );
  if (total === 0) return;

  const rest = pos.h - nameH;
  const attrH = rest * (attrs.length / total);
  const pad = 0.08;
  const div = (y: number) => t.line({ x: pos.x, y }, { x: pos.x + pos.w, y }, { color: lineColor, width: 0.75, arrow: false });
  const members = (items: string[], y: number, h: number) =>
    t.text(
      items.map((s) => ({ text: s, fontSize: memFs, fontFace: fonts.body, color: fc, bold: false })),
      { x: pos.x + pad, y: y + 0.04, w: pos.w - 2 * pad, h: h - 0.08 },
      { align: "left", valign: "top", shrink: true },
    );

  const y1 = pos.y + nameH;
  div(y1);
  if (attrs.length) members(attrs, y1, attrH);
  if (methods.length) {
    const y2 = y1 + (attrs.length ? attrH : 0);
    if (attrs.length) div(y2);
    members(methods, y2, pos.y + pos.h - y2);
  }
}

/** State-diagram pseudo-states: `start` = a solid dot, `end` = a ring with a
 *  filled centre. Centred in the (small) node box from the layout. */
function paintStateMarker(t: DrawTarget, node: Node, pos: NodePosition, theme: ThemeConfig): void {
  const dot = theme.palette.accent;
  const d = Math.min(pos.w, pos.h);
  const cx = pos.x + pos.w / 2;
  const cy = pos.y + pos.h / 2;
  const box = (dd: number) => ({ x: cx - dd / 2, y: cy - dd / 2, w: dd, h: dd });
  if (node.shape === "end") {
    t.shape("circle", box(d), { fill: null, line: { color: dot, width: 1.5 } });
    t.shape("circle", box(d * 0.5), { fill: dot, line: { color: dot, width: 0 } });
  } else {
    t.shape("circle", box(d), { fill: dot, line: { color: dot, width: 0 } });
  }
}

export function paintShape(
  t: DrawTarget,
  node: Node,
  pos: NodePosition,
  style: ResolvedStyle,
  theme: ThemeConfig,
  layoutScale: number,
): void {
  if (node.shape === "class" || node.shape === "entity") {
    paintClassNode(t, node, pos, style, theme, layoutScale);
    return;
  }
  if (node.shape === "start" || node.shape === "end") {
    paintStateMarker(t, node, pos, theme);
    return;
  }
  const fillColor = style.fill ?? theme.palette.navy;
  const fonts = theme.fonts;
  const fontSize = scaledFontSize(style.font_size, layoutScale);
  const fontColor = style.font_color;

  const line: LineSpec = style.border
    ? { color: style.border, width: style.border_width, dash: style.border_dash }
    : { color: fillColor, width: 0 };

  t.shape(node.shape, { x: pos.x, y: pos.y, w: pos.w, h: pos.h }, { fill: fillColor, line });

  // A built-in icon sits at the LEFT of the node; the label shifts right beside it.
  // Resolve aliases / loose casing ("db" → "database") so upstream output is forgiven.
  let labelBox = { x: pos.x, y: pos.y, w: pos.w, h: pos.h };
  let labelAlign: "center" | "left" = "center";
  const iconName = normalizeIconName(node.icon);
  if (iconName) {
    const iconS = Math.min(pos.h - 0.16, 0.55);
    const iconX = pos.x + 0.12;
    paintIcon(t, iconName, iconX, pos.y + (pos.h - iconS) / 2, iconS, fontColor);
    labelBox = { x: iconX + iconS + 0.1, y: pos.y, w: Math.max(0.3, pos.w - (iconS + 0.34)), h: pos.h };
    labelAlign = "left";
  }

  if (node.sublabel) {
    const subFs = scaledFontSize(Math.max(style.font_size - 3, 7), layoutScale);
    t.text(
      [
        { text: node.sublabel, fontSize: subFs, fontFace: fonts.body, color: fontColor, bold: false },
        { text: node.label, fontSize, fontFace: fonts.heading, color: fontColor, bold: style.font_bold },
      ],
      labelBox,
      { align: labelAlign, valign: "middle", shrink: true },
    );
  } else {
    const fontName =
      node.shape === "rounded_rect" || node.shape === "circle" || node.shape === "oval"
        ? style.font_bold
          ? fonts.heading
          : fonts.body
        : fonts.body;
    t.text(
      [{ text: node.label, fontSize, fontFace: fontName, color: fontColor, bold: style.font_bold }],
      labelBox,
      { align: labelAlign, valign: "middle", shrink: true },
    );
  }
}

export function paintPath(
  t: DrawTarget,
  points: ConnectionPoint[],
  opts: EdgeLineOpts,
): void {
  if (points.length < 2) return;
  for (let i = 0; i < points.length - 2; i++) {
    t.line(points[i], points[i + 1], { ...opts, arrow: false });
  }
  t.line(points[points.length - 2], points[points.length - 1], opts);
}

// ── UML class-diagram relationship rendering ──

export interface UmlEdgeStyle {
  marker: "triangle" | "diamond" | null; // end decoration (else a plain arrow)
  end: "from" | "to"; // which end the marker / arrow sits on
  filled: boolean; // filled (composition) vs hollow
  dash: boolean; // realization / dependency are dashed
  endArrow: boolean; // association / dependency keep an open arrow at `to`
}

/** How a UML relation draws: hollow triangle = inheritance/realization (dashed),
 *  filled/hollow diamond = composition/aggregation, open arrow = dependency/association. */
export function umlEdgeStyle(relation: RelationType): UmlEdgeStyle {
  switch (relation) {
    case "inheritance": return { marker: "triangle", end: "from", filled: false, dash: false, endArrow: false };
    case "realization": return { marker: "triangle", end: "from", filled: false, dash: true, endArrow: false };
    case "composition": return { marker: "diamond", end: "from", filled: true, dash: false, endArrow: false };
    case "aggregation": return { marker: "diamond", end: "from", filled: false, dash: false, endArrow: false };
    case "dependency": return { marker: null, end: "to", filled: false, dash: true, endArrow: true };
    default: return { marker: null, end: "to", filled: false, dash: false, endArrow: true }; // association
  }
}

/** The area an end decoration covers, reaching `len` back from the line's end (labels keep clear of it, #875). */
export function endMarkBox(points: readonly ConnectionPoint[], atEnd: boolean, len: number): Box {
  const P = atEnd ? points[points.length - 1] : points[0];
  const prev = atEnd ? points[points.length - 2] : points[1];
  const d = Math.hypot(P.x - prev.x, P.y - prev.y) || 1;
  const Q = { x: P.x - ((P.x - prev.x) / d) * len, y: P.y - ((P.y - prev.y) / d) * len };
  const half = 0.15; // half a crow's foot, the widest decoration
  return { x: Math.min(P.x, Q.x) - half, y: Math.min(P.y, Q.y) - half, w: Math.abs(P.x - Q.x) + 2 * half, h: Math.abs(P.y - Q.y) + 2 * half };
}

/** How far each cardinality's marker reaches from the entity (paintCrowFoot's own numbers). */
export const CROW_FOOT_REACH: Record<Cardinality, number> = { one: 0.14, zero_one: 0.36, one_many: 0.34, zero_many: 0.54 };
/** Likewise for the UML triangle / diamond (paintUmlMarker). */
export const UML_MARKER_REACH = 0.32;

/** Draw the UML end-marker (triangle/diamond) at the chosen end of the routed path. */
export function paintUmlMarker(
  t: DrawTarget,
  points: ConnectionPoint[],
  end: "from" | "to",
  kind: "triangle" | "diamond",
  filled: boolean,
  color: string,
  width: number,
): void {
  if (points.length < 2) return;
  const P = end === "to" ? points[points.length - 1] : points[0];
  const prev = end === "to" ? points[points.length - 2] : points[1];
  const len = Math.hypot(P.x - prev.x, P.y - prev.y) || 1;
  const ux = (P.x - prev.x) / len; // unit vector pointing INTO the node at P
  const uy = (P.y - prev.y) / len;
  const size = 0.16;
  const half = 0.1;
  const px = -uy; // perpendicular
  const py = ux;
  const bx = P.x - ux * size; // base centre (one marker back from P)
  const by = P.y - uy * size;
  const a = { x: bx + px * half, y: by + py * half };
  const b = { x: bx - px * half, y: by - py * half };
  const ln = (p1: ConnectionPoint, p2: ConnectionPoint) => t.line(p1, p2, { color, width, arrow: false });

  if (kind === "triangle") {
    ln(P, a); ln(a, b); ln(b, P); // hollow triangle, apex at the node
  } else if (filled) {
    // a small filled diamond (composition) centred just outside the node edge
    t.shape("diamond", { x: bx - half, y: by - half, w: half * 2, h: half * 2 }, { fill: color, line: { color, width } });
  } else {
    const back = { x: P.x - ux * size * 2, y: P.y - uy * size * 2 };
    ln(P, a); ln(a, back); ln(back, b); ln(b, P); // hollow diamond (aggregation)
  }
}

/** ER crow's-foot cardinality marker at one end of a relationship line.
 *  `one`=a bar, `many`=a crow's foot, `zero_*`=a small open circle (combined). */
export function paintCrowFoot(
  t: DrawTarget,
  points: ConnectionPoint[],
  atEnd: boolean,
  card: Cardinality,
  color: string,
  width: number,
): void {
  if (points.length < 2) return;
  const P = atEnd ? points[points.length - 1] : points[0];
  const prev = atEnd ? points[points.length - 2] : points[1];
  let dx = P.x - prev.x, dy = P.y - prev.y;
  const len = Math.hypot(dx, dy) || 1;
  dx /= len; dy /= len;          // unit vector pointing INTO the entity at P
  const px = -dy, py = dx;       // perpendicular
  const mw = Math.max(width, 1.75); // bolder than the line so the cardinality reads clearly
  const at = (d: number) => ({ x: P.x - dx * d, y: P.y - dy * d });
  const seg = (a: ConnectionPoint, b: ConnectionPoint) => t.line(a, b, { color, width: mw, arrow: false });
  const tick = (d: number, h: number) => {
    const c = at(d);
    seg({ x: c.x - px * h, y: c.y - py * h }, { x: c.x + px * h, y: c.y + py * h });
  };
  const ring = (d: number, r: number) => {
    const c = at(d);
    t.shape("circle", { x: c.x - r, y: c.y - r, w: 2 * r, h: 2 * r }, { fill: null, line: { color, width: mw } });
  };

  const many = card === "zero_many" || card === "one_many";
  const zero = card === "zero_one" || card === "zero_many";
  const one = card === "one" || card === "one_many";

  if (many) {
    const apex = at(0.26), e = at(0.02), s = 0.15;
    seg(apex, { x: e.x - px * s, y: e.y - py * s });
    seg(apex, { x: e.x + px * s, y: e.y + py * s });
    seg(apex, e);
  }
  if (one) tick(many ? 0.34 : 0.14, 0.13);
  if (zero) ring(many ? 0.46 : 0.28, 0.075);
}

export function paintHeaderBar(t: DrawTarget, title: string, theme: ThemeConfig): void {
  const ds = theme.diagram_style;
  const fonts = theme.fonts;

  t.shape("rect", { x: 0, y: 0, w: SLIDE_W, h: 1.15 }, { fill: ds.header_bar_color, line: { width: 0 } });
  t.shape("rect", { x: 0, y: 0, w: 0.08, h: 1.15 }, { fill: theme.palette.accent, line: { width: 0 } });
  t.text(
    [{ text: title, fontSize: 28, fontFace: fonts.heading, color: ds.header_font_color, bold: true }],
    { x: 0.5, y: 0.18, w: 10, h: 0.55 },
    { align: "left" },
  );
}
