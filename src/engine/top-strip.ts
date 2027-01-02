/**
 * top-strip.ts — ページ右上の小さな行：`Sticker:` の札（「試案」「速報」）と、`Tracker: on` の章の一覧（今の章を強調）。純粋（R2）。
 *
 *  - どちらもテンプレートの枠を要らない。題名より上の空いた帯に、```layout ブロックと同じ部品で描く（書き出しは動かせる図形）。
 *  - 題名が 2 行で帯まで届く、右上にロゴがある、といったページでは、残った幅に置く。章の一覧が入らなければ「2/5 章の名前」に縮める。
 *  - 題名が上端の幅いっぱいにあって横に空きが無ければ、題名の下の空きに置く。どこにも置けない行は planTopStrip の lost に
 *    入り、診断が知らせる（#1301）。
 *  - 章の一覧の中身は deck-sections が描く直前に入れる（原稿には `Tracker: on` の 1 行しか残らない）。
 *  - プレビューと書き出しが同じ結果を読む（R8）。
 */
import type { PlaceholderContent, SlideIR } from "./slide-schema";
import type { LayoutInfo } from "./template-loader";
import type { Box } from "./draw-target";
import type { DiagramFonts } from "./diagram-fonts";
import { contrastRatio } from "./contrast";
import { planLayoutBlock, type LayoutBlockOpts } from "./layout-block-paint";
import { figureBackdrop, type MasterPage } from "./figure-backdrop";
import { estTextWidth } from "./draw-target";
import { fitTitle } from "./title-fit";
import { kickerLine } from "./kicker-line";
import { SLIDE_W } from "./layout-engine";
import { placedFigures } from "./figure-placement";

const TOP = 0.12;
/** 表紙は縁の飾りが多いので、少し内側に置く。 */
const COVER_TOP = 0.45;
const HEIGHT = 0.27;
const TEXT_PT = 10;
const GAP = 0.1;
/** これより広い飾りは、ロゴではなく題名の帯や背景として扱う。 */
const PANEL_W = 6;
/** これより狭いと札も入らない。 */
const MIN_W = 0.6;
/** 題名の下に置くときの、上下の間。 */
const GAP_BELOW = 0.05;
/** これより下は内容の場所。「右上」とは言えない。 */
const LOWEST = 2;

export interface TopStrip { source: string; box: Box; opts: LayoutBlockOpts }
export type StripPage = MasterPage & { themeColors?: Record<string, string>; masterImages?: readonly Box[]; masterStaticTexts?: readonly { style: Box }[] };

const lineOf = (c: PlaceholderContent | undefined): string[] => (c?.paragraphs ?? []).map((p) => p.segments.map((s) => s.text).join("").trim()).filter(Boolean);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** `Tracker:` の値。"off" で止め、それ以外で始める。 */
export const trackerOff = (value: string): boolean => /^(?:off|なし|オフ)$/i.test(value.trim());

const chip = (text: string, style: string) => `<div style="padding:3px 9px; border-radius:3px; ${style}"><p>${text}</p></div>`;
const sticker = (text: string) => chip(`<strong>${esc(text)}</strong>`, "background:var(--bg1); border:1px solid var(--accent1)");
const here = (text: string) => chip(`<strong>${esc(text)}</strong>`, "background:var(--accent1)");

/** 帯の高さに文字がかかる枠の、左端と右端。 */
function textSpan(layout: LayoutInfo, at: number, bound: ReadonlyMap<string, PlaceholderContent>): { x: number; right: number }[] {
  return layout.placeholders.flatMap((ph) => {
    const c = bound.get(ph.idx), s = ph.style;
    if (!c || !lineOf(c).length || s.y >= at + HEIGHT || !(s.w > 0)) return [];
    const fit = fitTitle(c.paragraphs, s);
    const lines = Math.max(1, fit.lines), textH = Math.min(s.h, (lines * fit.fontPt * 1.2) / 72);
    const top = ph.anchor === "b" ? s.y + s.h - textH : ph.anchor === "ctr" ? s.y + (s.h - textH) / 2 : s.y;
    if (top >= at + HEIGHT) return [];
    const w = lines > 1 ? s.w : Math.min(s.w, Math.max(...lineOf(c).map((l) => estTextWidth(l, fit.fontPt))) / 72 + 0.2);
    return [{ x: s.x, right: s.x + w }];
  });
}

type Rect = Pick<Box, "x" | "y" | "w" | "h">;
const meets = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const holds = (a: Rect, b: Rect) => a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h;

/**
 * #1301: 題名が上端の幅いっぱいにあって横に空きが無いときの置き場 = 題名の下、次の内容までの空き。右端は上の帯と同じ。
 * テンプレートの枠（使っていないものも）・飾り・ロゴ・このスライドで足した行のどれにも掛からない所だけを返す。
 */
function belowTitle(slide: SlideIR, layout: LayoutInfo, bound: ReadonlyMap<string, PlaceholderContent>, page: StripPage, at: number, right: number): Box | undefined {
  const inWay = layout.placeholders.filter((p) => bound.has(p.idx) && p.style.w > 0 && p.style.y < at + HEIGHT).map((p) => p.style);
  if (inWay.length === 0) return undefined;
  const box = { x: right - SLIDE_W / 2, y: Math.max(...inWay.map((s) => s.y + s.h)) + GAP_BELOW, w: SLIDE_W / 2, h: HEIGHT };
  const { subtitleBand: sub, takeawayBand: takeaway } = layout;
  const shapes: readonly Rect[] = [...layout.decorations, ...(layout.slidePanels ?? []), ...(layout.hidesMasterShapes ? [] : (page.masterDecorations ?? []))];
  const taken: readonly Rect[] = [
    ...layout.placeholders.filter((p) => p.style.w > 0).map((p) => p.style),
    ...placedFigures(slide).flatMap((f) => (f.figure.kind === "image" && f.figure.rect ? [f.figure.rect] : [])),
    ...layout.images, ...layout.staticTexts.map((s) => s.style), ...(layout.rules ?? []),
    ...(layout.hidesMasterShapes ? [] : [...(page.masterImages ?? []), ...(page.masterStaticTexts ?? []).map((s) => s.style)]),
    ...(sub && "rect" in sub ? [sub.rect] : []), ...(takeaway ? [takeaway.rect] : []),
  ];
  const content = Math.min(...layout.placeholders.map((p) => p.style.y).filter((y) => y > box.y - GAP_BELOW), LOWEST);
  // A line of the template under the title: go past it. What lies behind the whole strip (a band, a card) is no obstacle.
  const hit = () => [...taken, ...shapes.filter((d) => !holds(d, box))].find((b) => meets(b, box));
  for (let b = hit(); b && box.y + HEIGHT <= content; b = hit()) box.y = b.y + b.h + GAP_BELOW;
  return box.y + HEIGHT <= content ? box : undefined;
}

export interface TopStripPlan {
  strip?: TopStrip;
  /** 書いてあるのに、このページには置く所が無くて描かれない行。診断が知らせる（#1301）。 */
  lost: ("sticker" | "tracker")[];
}

/** このスライドの右上の行と、描けなかった行。`bound` は描く内容の割り当て（planFieldRescue と同じもの）。 */
export function planTopStrip(slide: SlideIR, layout: LayoutInfo, bound: ReadonlyMap<string, PlaceholderContent>, page: StripPage, fonts?: DiagramFonts): TopStripPlan {
  const placed = new Set(bound.values());
  const row = (idx: string) => slide.placeholders.find((c) => c.idx === idx && !placed.has(c));
  const tag = lineOf(row("sticker")).join(" ");
  const chapters = row("tracker")?.paragraphs ?? [];
  if (!tag && chapters.length < 2) return { lost: [] };

  const at = slide.placeholders.some((p) => p.idx === "0") ? COVER_TOP : TOP;
  const boxes = layout.placeholders.filter((p) => p.style.w > 0 && p.inferredFunction !== "chrome").map((p) => p.style);
  let right = Math.min(SLIDE_W - 0.3, Math.max(SLIDE_W / 2, ...boxes.map((b) => b.x + b.w)));
  const edge = right;
  const marks: readonly Box[] = [
    ...layout.images, ...layout.decorations, ...layout.staticTexts.map((s) => s.style),
    ...(layout.hidesMasterShapes ? [] : [...(page.masterImages ?? []), ...(page.masterDecorations ?? []), ...(page.masterStaticTexts ?? []).map((s) => s.style)]),
  ].filter((d) => d.w < PANEL_W && d.x > SLIDE_W / 2 && d.y < at + HEIGHT && d.y + d.h > at);
  for (const d of [...marks].sort((a, b) => b.x - a.x)) if (d.x + d.w > right - 3) right = Math.min(right, d.x - GAP);
  const kicker = lineOf(row("kicker")).join(" / "), line = kicker ? kickerLine(kicker, layout, bound) : undefined; // #1335
  const kickerSpan = line && line.rect.y < at + HEIGHT ? [{ right: line.rect.x + line.rect.w }] : [];
  const left = Math.max(right - SLIDE_W / 2, ...[...textSpan(layout, at, bound), ...kickerSpan].map((t) => t.right + GAP));

  const names = chapters.map((p) => p.segments.map((s) => s.text).join(""));
  const now = chapters.findIndex((p) => p.segments.some((s) => s.bold));
  const drawnIn = (box: Box): TopStripPlan => {
    const end = box.x + box.w;
    const backdrop = figureBackdrop(page, layout, { ...box, x: end - Math.min(1, box.w), w: Math.min(1, box.w) });
    const { tx1 = "000000", bg1 = "FFFFFF" } = page.themeColors ?? {};
    const ink = backdrop && contrastRatio(bg1, backdrop) > contrastRatio(tx1, backdrop) ? "bg1" : "tx1";
    const opts: LayoutBlockOpts = { basePt: TEXT_PT, themeColors: page.themeColors, pageBg: backdrop?.replace("#", ""), checkContrast: false, fonts };
    const full = names.map((n, i) => (i === now ? here(n) : chip(esc(n), `color:var(--${ink})`))).join("");
    const short = now < 0 ? "" : here(`${now + 1}/${names.length} ${names[now]}`);
    const of = (tracker: string) => `<div style="display:flex; justify-content:flex-end; align-items:center; gap:4px">${tracker}${tag ? sticker(tag) : ""}</div>`;
    const tries = [...(names.length > 1 ? [full, short, now < 0 ? "" : here(`${now + 1}/${names.length}`)] : []), ""];
    const tracker = tries.find((s) => !planLayoutBlock(of(s), box, opts).issues.some((i) => i.code === "overflow")) ?? "";
    const strip = tag || tracker ? { source: of(tracker), box, opts } : undefined;
    return { strip, lost: names.length > 1 && !tracker ? ["tracker"] : [] };
  };
  const beside = right - left < MIN_W ? undefined : drawnIn({ x: left, y: at, w: right - left, h: HEIGHT });
  if (beside?.strip) return beside;
  const below = belowTitle(slide, layout, bound, page, at, edge);
  return below ? drawnIn(below) : { lost: [...(tag ? ["sticker" as const] : []), ...(names.length > 1 ? ["tracker" as const] : [])] };
}

/** 描くものだけ（プレビューと書き出し）。 */
export const topStrip = (...args: Parameters<typeof planTopStrip>): TopStrip | undefined => planTopStrip(...args).strip;

const LABEL = { sticker: "右上のラベル（Sticker）", tracker: "章一覧（Tracker）" };
/** 描けなかった行の知らせ。描けていれば undefined。 */
export function lostStripMessage(lost: TopStripPlan["lost"], layoutName: string): string | undefined {
  if (lost.length === 0) return undefined;
  return `このレイアウト（${layoutName}）では題名の周りの空きが足りないため、${lost.map((k) => LABEL[k]).join("と")}を表示できません。題名を短くするか、別のレイアウトを選択してください`;
}
