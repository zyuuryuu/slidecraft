/**
 * panel-fit.ts — 比較・カード・数値・手順の面（淡い下地やカード）を、中身の高さに合わせる（純粋ロジック R2）。
 *
 * 面はレイアウトの飾りなので、スライドごとに縮められない。枠いっぱいの面に短い箇条書きを入れると大半が空き、
 * 作りかけに見える。そこでテンプレートの面は普通の量が入る高さにしておき（template-finish の shortPanels）、それより多い
 * ときだけ、同じ体裁の面をスライドの最背面に描いて下へ伸ばす。文字の枠は面の内側に収める。
 *
 *  - 伸ばす高さは全部の面でそろえる。列に図・表・画像があるときは、枠の下端まで伸ばす。
 *  - カードの下の結論（Callout.Bottom）は、面のすぐ下へ寄せ、淡い帯に載せる（文字だけの 1 行は見落とされる）。
 *
 * 面はテンプレートの XML の名前で見分ける（template-panels）。無いテンプレートと以前の
 * テンプレートでは同じ layout を返す。arrangedLayout から呼ばれ、プレビュー・書き出し・診断が同じ結果を読む（R8）。
 */
import { insetHeightIn } from "./text-insets";
import type { Paragraph, SlideIR } from "./slide-schema";
import type { DecoRect, LayoutInfo, PlaceholderInfo } from "./template-loader";
import { detectGroups } from "./group-layout";
import { slideBindingPlan } from "./group-binding";
import { placedFigures } from "./figure-placement";
import { placeholderRole } from "./template-catalog";
import { isBlankParagraphs } from "./placeholder-binding";
import { bodyTextHeightPt } from "./text-fit";
import { placeAt } from "./body-split";
import { drawnText } from "./drawn-text";
import { slideRoleContent } from "./title-fit";
import { EDGE, PANEL_PAD_X, PANEL_PAD_Y } from "./template-finish";
import { roundRectAdjXml } from "./ooxml-round-rect";
import { withShapeXfrm } from "./ooxml-geom";

const INSET_IN = 0.1; // 題名の枠の内側の余白（title-fit と同じ）
const EPS = 0.02;
const CALLOUT = "Callout.Bottom";
const CALLOUT_GAP = 0.25;
const CALLOUT_PAD_Y = 0.12;
const SUBTITLE_GAP = 0.15;
const SPARE = 0.1; // 折り返しが見積もりより少し増えても、枠の中に収まる

export type Layout = Pick<LayoutInfo, "placeholders"> & Partial<Pick<LayoutInfo, "name" | "decorations" | "slidePanels">>;

const emu = (inches: number) => Math.round(inches * 914400);
export const bottomOf = (b: { y: number; h: number }) => b.y + b.h;
export const textHeightIn = (paragraphs: readonly Paragraph[], p: PlaceholderInfo) => bodyTextHeightPt(paragraphs, p.style) / 72 + insetHeightIn(p.style);
/** 枠の idx → そこに描く段落（描くときの改行で測る）。 */
export function boundParagraphs(slide: SlideIR, layout: Layout): Map<string, readonly Paragraph[]> {
  const byIdx = new Map(layout.placeholders.map((p) => [p.idx, p] as const));
  return new Map(slideBindingPlan(slide, layout as LayoutInfo).assignments.flatMap(({ placeholder, content }) => {
    const ph = byIdx.get(placeholder.idx);
    return ph && !isBlankParagraphs(content.content.paragraphs) ? [[ph.idx, drawnText(slide, content.content, ph).paragraphs] as const] : [];
  }));
}

/** 面の列に入る枠（見出し・本文など）を上から順に。 */
export const slotsOn = (panel: DecoRect, phs: readonly PlaceholderInfo[]) => phs
  .filter(({ style: s }) => s.x >= panel.x - EPS && s.x + s.w <= panel.x + panel.w + EPS && s.y >= panel.y - EPS && s.y < bottomOf(panel))
  .sort((a, b) => a.style.y - b.style.y);

/** 面を中身の高さに合わせた layout。面の無いテンプレートでは同じ object。 */
export function fitPanels<L extends Layout>(slide: SlideIR, layout: L): L {
  const panels = (layout.decorations ?? []).filter((d) => d.panelXml);
  if (panels.length === 0 || layout.slidePanels || layout.placeholders.some((p) => placeholderRole(p) === "picture")) return layout; // 画像の横のカードは高さを変えない
  const bound = boundParagraphs(slide, layout);
  const figures = placedFigures(slide).length > 0;
  const columns = panels.map((panel) => ({ panel, last: slotsOn(panel, layout.placeholders).pop() }));
  const full = Math.max(...columns.map(({ panel, last }) => Math.max(bottomOf(panel), last ? bottomOf(last.style) + PANEL_PAD_Y : 0)));
  const need = figures ? full : Math.max(...columns.map(({ panel, last }) =>
    Math.max(bottomOf(panel), last && bound.has(last.idx) ? last.style.y + textHeightIn(bound.get(last.idx)!, last) + SPARE + PANEL_PAD_Y : 0)));
  const bottom = Math.min(full, need);

  const isEdge = (d: DecoRect, p: DecoRect) => !d.panelXml && d.h < 2 * EDGE && Math.abs(d.y - p.y) < EPS && Math.abs(d.x - p.x) < EPS;
  const edge = (layout.decorations ?? []).find((d) => isEdge(d, panels[0]));
  const slidePanels: DecoRect[] = panels.filter((p) => bottom > bottomOf(p) + EPS).map((p) => {
    const top = edge ? p.y + EDGE : p.y; // 上の色の線は、テンプレートのものを見せる
    return { ...p, y: top, h: bottom - top };
  });
  const moved = new Map<string, PlaceholderInfo>();
  for (const { last } of columns) if (last) moved.set(last.idx, placeAt(last, { ...last.style, h: bottom - PANEL_PAD_Y - last.style.y }));

  const callout = layout.placeholders.find((p) => p.name === CALLOUT && bound.has(p.idx));
  if (callout && edge) {
    const s = callout.style;
    const text = { ...callout, style: { ...s, w: s.w - 2 * PANEL_PAD_X } };
    const h = Math.max(textHeightIn(bound.get(callout.idx)!, text) + 2 * CALLOUT_PAD_Y, 0.6);
    const band = { x: s.x, y: Math.max(bottom + CALLOUT_PAD_Y, Math.min(bottom + CALLOUT_GAP, bottomOf(s) - h)), w: s.w, h };
    slidePanels.push({ ...band, color: panels[0].color }, { ...band, w: EDGE, color: edge.color });
    moved.set(callout.idx, placeAt(callout, { ...band, x: band.x + PANEL_PAD_X, w: band.w - 2 * PANEL_PAD_X }));
  }
  return { ...layout, placeholders: layout.placeholders.map((p) => moved.get(p.idx) ?? p), ...(slidePanels.length ? { slidePanels } : {}) };
}

/** 面の無い手順の本文の枠を、いちばん長い中身の高さに縮めた layout（SlideCraft のテンプレートだけ）。 */
export function snugSteps<L extends Layout>(slide: SlideIR, layout: L): L {
  if (slide.groupKind !== "step" || (layout.decorations ?? []).some((d) => d.panelXml) || placedFigures(slide).length > 0) return layout;
  const bound = boundParagraphs(slide, layout);
  const bodies = (detectGroups({ ...(layout as Layout) } as LayoutInfo)?.groups ?? []).flatMap((g) => g.filter((c) => c.role === "body").slice(-1))
    .flatMap((c) => layout.placeholders.filter((p) => p.idx === c.phIdx && p.flush && bound.has(p.idx)));
  if (bodies.length === 0) return layout;
  const h = Math.max(...bodies.map((p) => textHeightIn(bound.get(p.idx)!, p))) + SPARE;
  const idxs = new Set(bodies.filter((p) => p.style.h > h).map((p) => p.idx));
  return { ...layout, placeholders: layout.placeholders.map((p) => (idxs.has(p.idx) ? placeAt(p, { ...p.style, h }) : p)) };
}

/** 左の帯の中（題名の下に副題の枠がある型）で、副題を題名の最後の行のすぐ下へ寄せた layout。 */
export function snugSubtitle<L extends Layout>(slide: SlideIR, layout: L): L {
  const title = layout.placeholders.find((p) => p.name === "SlideTitle.Header" && p.flush && (p.anchor ?? "t") === "t");
  const sub = layout.placeholders.find((p) => p.name === "SlideSubtitle.Header" && p.flush);
  const content = slideRoleContent(slide, "title");
  if (!title || !sub || !content || sub.style.y < bottomOf(title.style) - EPS || !boundParagraphs(slide, layout).has(sub.idx)) return layout;
  const { paragraphs, titlePt = title.style.fontSize } = drawnText(slide, content, title);
  const lines = paragraphs.reduce((n, p) => n + p.segments.reduce((k, s) => k + s.text.split("\n").length - 1, 1), 0);
  const y = title.style.y + INSET_IN + (lines * titlePt * 1.2) / 72 + SUBTITLE_GAP;
  return y >= sub.style.y ? layout : { ...layout, placeholders: layout.placeholders.map((p) => (p === sub ? placeAt(p, { ...p.style, y }) : p)) };
}

/** スライドに描く面の XML（最背面に置く。テンプレートの面の写しは、塗りも同じ）。 */
export function slidePanelXml(id: number, d: DecoRect): string {
  const box = { x: emu(d.x), y: emu(d.y), cx: emu(d.w), cy: emu(d.h) };
  if (d.panelXml) {
    return withShapeXfrm(d.panelXml, box)
      .replace(/<p:cNvPr id="\d+" name="[^"]*"/, `<p:cNvPr id="${id}" name="Panel${id}"`)
      .replace(/(<a:prstGeom prst="roundRect">)[\s\S]*?(<\/a:prstGeom>)/, `$1${roundRectAdjXml(d.radius ?? 0, d.w, d.h)}$2`);
  }
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Panel${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>`
    + `<p:spPr><a:xfrm><a:off x="${box.x}" y="${box.y}"/><a:ext cx="${box.cx}" cy="${box.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`
    + `<a:solidFill><a:srgbClr val="${d.color}"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>`;
}
