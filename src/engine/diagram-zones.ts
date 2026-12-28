/**
 * diagram-zones.ts — Group zones, swimlanes, and fan-in/out bus drawing.
 *
 * The "container" half of the diagram painter; issues DrawTarget commands.
 * Node/edge/label drawing lives in diagram-draw.ts.
 */

import { LaneStyleSchema, type DiagramSpec, type GroupStyle, type EdgeStyle, type LaneStyle } from "./schema";
import { figureColorsOf, type ThemeConfig } from "./theme";
import {
  cpCoords,
  SLIDE_W,
  SLIDE_H,
  type NodePosition,
  type LaneInfo,
} from "./layout-engine";
import { isNested, NAME_H } from "./nested-layout";
import { estTextWidth, scaledFontSize, wrapToWidth, type Box, type DrawTarget } from "./draw-target";
import { TEXT_LINE_EM } from "./figure-text";
import type { Segment } from "./edge-label-place";
import { chosenColor, labelInk } from "./diagram-label-ink";

export function paintGroupZones(
  t: DrawTarget,
  spec: DiagramSpec,
  posMap: Map<string, NodePosition>,
  theme: ThemeConfig,
  layoutScale: number,
  textScale = 1,
  tallNames = false,
): { boxes: Map<string, [number, number, number, number]>; names: Box[] } {
  const ds = theme.diagram_style;
  const fonts = theme.fonts;

  const BASE_DEPTH_PAD: Record<number, number> = { 0: 0.25, 1: 0.18, 2: 0.12 };
  const placed = isNested(spec); // the layout has placed the frames themselves
  const BASE_LABEL_H = placed ? NAME_H : tallNames ? 0.4 : 0.25; // a figure arranged for a small box keeps room for readable group names
  const padScale = Math.max(layoutScale, 0.4);
  const DEPTH_PAD: Record<number, number> = {};
  for (const [k, v] of Object.entries(BASE_DEPTH_PAD)) {
    DEPTH_PAD[Number(k)] = Math.max(0.06, v * padScale);
  }
  const LABEL_HEIGHT = Math.max(0.1, BASE_LABEL_H * padScale);

  const groupMap = new Map(spec.groups.map((g) => [g.id, g]));

  function getGroupDepth(gid: string): number {
    let depth = 0;
    let cur = groupMap.get(gid);
    while (cur?.parent) {
      depth++;
      cur = groupMap.get(cur.parent);
    }
    return depth;
  }

  function getGroupChildren(gid: string): string[] {
    return spec.groups.filter((g) => g.parent === gid).map((g) => g.id);
  }

  const sortedGroups = [...spec.groups].sort(
    (a, b) => getGroupDepth(b.id) - getGroupDepth(a.id),
  );

  const groupBboxes = new Map<string, [number, number, number, number]>();

  for (const grp of sortedGroups) {
    const depth = getGroupDepth(grp.id);
    const pad = DEPTH_PAD[depth] ?? 0.1;
    if (placed) {
      const p = posMap.get(grp.id);
      if (p) groupBboxes.set(grp.id, [p.x, p.y, p.x + p.w, p.y + p.h]);
      continue;
    }

    const ptsX: number[] = [];
    const ptsY: number[] = [];
    const ptsXE: number[] = [];
    const ptsYE: number[] = [];

    for (const n of spec.nodes) {
      if (n.group === grp.id) {
        const p = posMap.get(n.id);
        if (p) {
          ptsX.push(p.x);
          ptsY.push(p.y);
          ptsXE.push(p.x + p.w);
          ptsYE.push(p.y + p.h);
        }
      }
    }

    for (const childId of getGroupChildren(grp.id)) {
      const cb = groupBboxes.get(childId);
      if (cb) {
        ptsX.push(cb[0]);
        ptsY.push(cb[1]);
        ptsXE.push(cb[2]);
        ptsYE.push(cb[3]);
      }
    }

    if (ptsX.length === 0) continue;

    const minX = Math.min(...ptsX) - pad;
    const minY = Math.min(...ptsY) - pad - LABEL_HEIGHT;
    const maxX = Math.max(...ptsXE) + pad;
    const maxY = Math.max(...ptsYE) + pad;

    groupBboxes.set(grp.id, [minX, minY, maxX, maxY]);
  }

  const names: Box[] = []; // where the names' ink lies (#875: edge labels keep clear of it)
  const drawOrder = [...spec.groups].sort(
    (a, b) => getGroupDepth(a.id) - getGroupDepth(b.id),
  );

  for (const grp of drawOrder) {
    const bbox = groupBboxes.get(grp.id);
    if (!bbox) continue;

    const [minX, minY, maxX, maxY] = bbox;
    const depth = getGroupDepth(grp.id);
    const gs: GroupStyle = grp.style ?? {
      border: "#94A3B8",
      border_dash: true,
    };

    t.shape(
      "rounded_rect",
      { x: minX, y: minY, w: maxX - minX, h: maxY - minY },
      {
        fill: gs.fill ?? null,
        line: { color: chosenColor(gs.border) ?? ds.edge_color, width: ds.group_border_width, dash: gs.border_dash },
        rectRadius: 0.1,
      },
    );

    const labelW = Math.min(maxX - minX - 0.1, 3.0);
    const baseFs = scaledFontSize(Math.max(ds.group_label_font_size - depth, 7), layoutScale, 5.0);
    // enlarged with the nodes' text, as far as the strip above them holds it (figure-text)
    const roomFs = Math.min((LABEL_HEIGHT * 72) / TEXT_LINE_EM, (baseFs * labelW * 72) / Math.max(1, estTextWidth(grp.label, baseFs)));
    // enlarged names are one size at every depth
    const wantedFs = textScale > 1 ? scaledFontSize(ds.group_label_font_size, layoutScale) * textScale : baseFs;
    const labelFs = Math.max(baseFs, Math.min(wantedFs, roomFs));

    const labelBox = { x: minX + 0.08, y: minY + 0.04, w: Math.max(labelW, 0.3), h: LABEL_HEIGHT };
    const labelColor = labelInk(gs.border, { x: labelBox.x + labelBox.w / 2, y: labelBox.y + labelBox.h / 2 }, { spec, groups: groupBboxes }, theme);

    t.text(
      [{ text: grp.label, fontSize: labelFs, fontFace: fonts.body, color: labelColor, bold: true }],
      labelBox,
      { align: "left", shrink: true },
    );
    names.push({ ...labelBox, w: Math.min(labelBox.w, 0.1 + estTextWidth(grp.label, labelFs) / 72) });
  }

  return { boxes: groupBboxes, names };
}

/** The size of a lane's name before it is enlarged. */
export const LANE_NAME_PT = 11;
const LANE_DEFAULTS = LaneStyleSchema.parse({});

/** A lane's style, with the template's colours where it still has the schema's (= not chosen, #945). */
function laneColors(style: LaneStyle, theme: ThemeConfig): LaneStyle {
  const { figure } = theme;
  if (!figure) return style;
  const isDefault = (key: "header_fill" | "header_font_color" | "border") => style[key].toUpperCase() === LANE_DEFAULTS[key].toUpperCase();
  const header = isDefault("header_fill")
    ? { header_fill: figure.box.fill, header_font_color: isDefault("header_font_color") ? figure.box.ink : style.header_font_color }
    : {};
  return { ...style, ...header, border: isDefault("border") ? figure.lane.border : style.border };
}

/** Returns what an edge label keeps clear of (#875): each lane's header and the page-coloured gap between two bands. */
export function paintSwimlanes(
  t: DrawTarget,
  laneInfos: LaneInfo[],
  direction: string,
  contentTop: number,
  theme: ThemeConfig,
  textScale = 1,
): Box[] {
  const marks: Box[] = [];
  const isHorizontal = direction === "LR" || direction === "RL";
  const fonts = theme.fonts;
  const laneHeaderSize = 0.6;
  const { lane } = figureColorsOf(theme);
  // one size for all lanes: as large as asked, while every name fits its header
  const bands = laneInfos.filter((l) => l.laneId !== "__default__");
  const fits = (pt: number) => bands.every((l) => {
    const [w, h] = isHorizontal ? [laneHeaderSize - 0.1, l.crossSize] : [l.crossSize, laneHeaderSize - 0.1];
    const lines = isHorizontal ? wrapToWidth(l.label, w * 72, pt) : [l.label];
    return lines.every((s) => estTextWidth(s, pt) <= w * 72) && (lines.length * pt * TEXT_LINE_EM) / 72 <= h;
  });
  let nameFs = LANE_NAME_PT * Math.max(1, textScale);
  while (nameFs > LANE_NAME_PT && !fits(nameFs)) nameFs = Math.max(LANE_NAME_PT, nameFs / 1.04);

  for (let i = 0; i < laneInfos.length; i++) {
    const li = laneInfos[i];
    if (li.laneId === "__default__") continue;

    const ls = laneColors(li.style, theme);
    const bandFill = ls.band_fill ?? lane.bands[i % 2];
    const mainEnd = li.mainEnd ?? (isHorizontal ? SLIDE_W : SLIDE_H);
    const end = li.crossOrigin + li.crossSize;
    const gap = i < laneInfos.length - 1 ? laneInfos[i + 1].crossOrigin - end : 0;
    marks.push(...(isHorizontal
      ? [{ x: 0, y: li.crossOrigin, w: laneHeaderSize, h: li.crossSize }, { x: 0, y: end, w: mainEnd, h: gap }]
      : [{ x: li.crossOrigin, y: contentTop, w: li.crossSize, h: laneHeaderSize }, { x: end, y: contentTop, w: gap, h: mainEnd - contentTop }]));

    if (isHorizontal) {
      t.shape("rect", { x: 0, y: li.crossOrigin, w: mainEnd, h: li.crossSize }, { fill: bandFill });
      t.shape("rect", { x: 0, y: li.crossOrigin, w: laneHeaderSize, h: li.crossSize }, { fill: ls.header_fill });
      t.text(
        [{ text: li.label, fontSize: nameFs, fontFace: fonts.heading, color: ls.header_font_color, bold: true }],
        { x: 0.05, y: li.crossOrigin, w: laneHeaderSize - 0.1, h: li.crossSize },
        { align: "center", valign: "middle", wrap: true },
      );
      if (i < laneInfos.length - 1) {
        const sepY = li.crossOrigin + li.crossSize;
        t.line({ x: 0, y: sepY }, { x: mainEnd, y: sepY }, { color: ls.border, width: ls.border_width });
      }
    } else {
      const bandTop = contentTop;
      const bandHeight = mainEnd - bandTop;
      t.shape("rect", { x: li.crossOrigin, y: bandTop, w: li.crossSize, h: bandHeight }, { fill: bandFill });
      t.shape("rect", { x: li.crossOrigin, y: contentTop, w: li.crossSize, h: laneHeaderSize }, { fill: ls.header_fill });
      t.text(
        [{ text: li.label, fontSize: nameFs, fontFace: fonts.heading, color: ls.header_font_color, bold: true }],
        { x: li.crossOrigin, y: contentTop + 0.05, w: li.crossSize, h: laneHeaderSize - 0.1 },
        { align: "center" },
      );
      if (i < laneInfos.length - 1) {
        const sepX = li.crossOrigin + li.crossSize;
        t.line({ x: sepX, y: bandTop }, { x: sepX, y: mainEnd }, { color: ls.border, width: ls.border_width });
      }
    }
  }
  return marks;
}

export function paintFanInBus(
  t: DrawTarget,
  targetId: string,
  sourceEdges: DiagramSpec["edges"],
  posMap: Map<string, NodePosition>,
  nodeShapeMap: Map<string, string>,
  direction: string,
  isFlowchart: boolean,
  theme: ThemeConfig,
  drawn: Segment[],
): Set<string> {
  const tp = posMap.get(targetId);
  if (!tp || sourceEdges.length < 3) return new Set();

  const handled = new Set<string>();
  const line: DrawTarget["line"] = (from, to, opts) => {
    t.line(from, to, opts);
    drawn.push([from, to]);
  };

  if (direction === "TB") {
    const sources = sourceEdges
      .map((e) => ({ edge: e, pos: posMap.get(e.from)! }))
      .filter((s) => s.pos)
      .sort((a, b) => a.pos.x - b.pos.x);

    const busY = (Math.max(...sources.map((s) => s.pos.y + s.pos.h)) + tp.y) / 2;
    const tgtCp = cpCoords(tp, 0, nodeShapeMap.get(targetId) ?? "rect");

    const ds = theme.diagram_style;
    const edgeColor = ds.edge_color;
    const edgeWidth = ds.edge_width;

    const stubXs: number[] = [];
    for (const { edge, pos: fp } of sources) {
      const srcCp = cpCoords(fp, 2, nodeShapeMap.get(edge.from) ?? "rect");
      const es: Partial<EdgeStyle> = edge.style ?? {};
      line(srcCp, { x: srcCp.x, y: busY }, {
        color: chosenColor(es.color) ?? edgeColor,
        width: es.width ?? edgeWidth,
        dash: es.dash ?? false,
      });
      stubXs.push(srcCp.x);
      handled.add(`${edge.from}->${edge.to}`);
    }

    const allXs = [...stubXs, tgtCp.x];
    line({ x: Math.min(...allXs), y: busY }, { x: Math.max(...allXs), y: busY }, { color: edgeColor, width: edgeWidth });
    line({ x: tgtCp.x, y: busY }, tgtCp, { color: edgeColor, width: edgeWidth, arrow: isFlowchart });
  }

  return handled;
}

export function paintFanOutBus(
  t: DrawTarget,
  sourceId: string,
  targetEdges: DiagramSpec["edges"],
  posMap: Map<string, NodePosition>,
  nodeShapeMap: Map<string, string>,
  direction: string,
  isFlowchart: boolean,
  theme: ThemeConfig,
  drawn: Segment[],
): Set<string> {
  const fp = posMap.get(sourceId);
  if (!fp || targetEdges.length < 3) return new Set();

  const handled = new Set<string>();
  const line: DrawTarget["line"] = (from, to, opts) => {
    t.line(from, to, opts);
    drawn.push([from, to]);
  };

  if (direction === "TB") {
    const targets = targetEdges
      .map((e) => ({ edge: e, pos: posMap.get(e.to)! }))
      .filter((tg) => tg.pos)
      .sort((a, b) => a.pos.x - b.pos.x);

    const busY = (fp.y + fp.h + Math.min(...targets.map((tg) => tg.pos.y))) / 2;
    const srcCp = cpCoords(fp, 2, nodeShapeMap.get(sourceId) ?? "rect");

    const ds = theme.diagram_style;
    const edgeColor = ds.edge_color;
    const edgeWidth = ds.edge_width;

    const stubXs: number[] = [];
    for (const { edge, pos: tp } of targets) {
      const tgtCp = cpCoords(tp, 0, nodeShapeMap.get(edge.to) ?? "rect");
      const es: Partial<EdgeStyle> = edge.style ?? {};
      line({ x: tgtCp.x, y: busY }, tgtCp, {
        color: chosenColor(es.color) ?? edgeColor,
        width: es.width ?? edgeWidth,
        arrow: isFlowchart,
        dash: es.dash ?? false,
      });
      stubXs.push(tgtCp.x);
      handled.add(`${edge.from}->${edge.to}`);
    }

    const allXs = [...stubXs, srcCp.x];
    line({ x: Math.min(...allXs), y: busY }, { x: Math.max(...allXs), y: busY }, { color: edgeColor, width: edgeWidth });
    line(srcCp, { x: srcCp.x, y: busY }, { color: edgeColor, width: edgeWidth });
  }

  return handled;
}
