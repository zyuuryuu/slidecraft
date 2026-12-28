/**
 * top-strip.ts — ページ右上の小さな行：`Sticker:` の札（「試案」「速報」）と、`Tracker: on` の章の一覧（今の章を強調）。純粋（R2）。
 *
 *  - どちらもテンプレートの枠を要らない。題名より上の空いた帯に、```layout ブロックと同じ部品で描く（書き出しは動かせる図形）。
 *  - 題名が 2 行で帯まで届く、右上にロゴがある、といったページでは、残った幅に置く。章の一覧が入らなければ「2/5 章の名前」に縮める。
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
import { SLIDE_W } from "./layout-engine";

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

/** このスライドの右上の行。書いていなければ undefined。`bound` は描く内容の割り当て（planFieldRescue と同じもの）。 */
export function topStrip(slide: SlideIR, layout: LayoutInfo, bound: ReadonlyMap<string, PlaceholderContent>, page: StripPage, fonts?: DiagramFonts): TopStrip | undefined {
  const placed = new Set(bound.values());
  const row = (idx: string) => slide.placeholders.find((c) => c.idx === idx && !placed.has(c));
  const tag = lineOf(row("sticker")).join(" ");
  const chapters = row("tracker")?.paragraphs ?? [];
  if (!tag && chapters.length < 2) return undefined;

  const at = slide.placeholders.some((p) => p.idx === "0") ? COVER_TOP : TOP;
  const boxes = layout.placeholders.filter((p) => p.style.w > 0 && p.inferredFunction !== "chrome").map((p) => p.style);
  let right = Math.min(SLIDE_W - 0.3, Math.max(SLIDE_W / 2, ...boxes.map((b) => b.x + b.w)));
  const marks: readonly Box[] = [
    ...layout.images, ...layout.decorations, ...layout.staticTexts.map((s) => s.style),
    ...(layout.hidesMasterShapes ? [] : [...(page.masterImages ?? []), ...(page.masterDecorations ?? []), ...(page.masterStaticTexts ?? []).map((s) => s.style)]),
  ].filter((d) => d.w < PANEL_W && d.x > SLIDE_W / 2 && d.y < at + HEIGHT && d.y + d.h > at);
  for (const d of [...marks].sort((a, b) => b.x - a.x)) if (d.x + d.w > right - 3) right = Math.min(right, d.x - GAP);
  const left = Math.max(right - SLIDE_W / 2, ...textSpan(layout, at, bound).map((t) => t.right + GAP));
  if (right - left < MIN_W) return undefined;
  const box = { x: left, y: at, w: right - left, h: HEIGHT };

  const backdrop = figureBackdrop(page, layout, { ...box, x: right - Math.min(1, box.w), w: Math.min(1, box.w) });
  const { tx1 = "000000", bg1 = "FFFFFF" } = page.themeColors ?? {};
  const ink = backdrop && contrastRatio(bg1, backdrop) > contrastRatio(tx1, backdrop) ? "bg1" : "tx1";
  const opts: LayoutBlockOpts = { basePt: TEXT_PT, themeColors: page.themeColors, pageBg: backdrop?.replace("#", ""), checkContrast: false, fonts };
  const names = chapters.map((p) => p.segments.map((s) => s.text).join(""));
  const now = chapters.findIndex((p) => p.segments.some((s) => s.bold));
  const full = names.map((n, i) => (i === now ? here(n) : chip(esc(n), `color:var(--${ink})`))).join("");
  const short = now < 0 ? "" : here(`${now + 1}/${names.length} ${names[now]}`);
  const of = (tracker: string) => `<div style="display:flex; justify-content:flex-end; align-items:center; gap:4px">${tracker}${tag ? sticker(tag) : ""}</div>`;
  const tries = [...(names.length > 1 ? [full, short, now < 0 ? "" : here(`${now + 1}/${names.length}`)] : []), ""].map(of);
  const source = tries.find((s) => !planLayoutBlock(s, box, opts).issues.some((i) => i.code === "overflow")) ?? tries[tries.length - 1];
  return { source, box, opts };
}
