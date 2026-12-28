/**
 * template-chrome.ts — 生成テンプレの「デザインの型」（#835・#822 の土台・純粋ロジック R2）。
 *
 * 本文系（family light）のレイアウトの体裁を、LayoutDef → LayoutDef の純粋変換で切り替える。
 * placeholder の名前・idx・type・役割は変えない（束縛と catalog はそのまま）。変わるのは枠の位置と大きさ、
 * 見出しの色、装飾（decos）、背景色（bg）、ヘッダーバーの有無（noBand）だけ。
 *
 *  - band:      現行（ベタ塗りのヘッダーバー＋白地）。恒等変換＝既存出力は byte-identical。
 *  - editorial: 帯なし。地の上に濃い色の大見出し、見出しの下にアクセント色の短い罫線、下端に細いフッター罫線。
 *  - sidebar:   左に全高の色帯（background）を置き、見出しは帯の中。本文は帯の右に入る。
 *  - card:      地は background、本文は列（x 方向に重なる枠のまとまり）ごとに canvas 色の角丸カードに載る。
 *
 * 見出しの枠は、title-fit が縮める下限の大きさで 2 行入る高さを持つ（#1014）。editorial と card は枠の下端を副題の
 * 上端に合わせて下寄せにするので、1 行の見出しは副題のすぐ上に付き、2 行目は上へ伸びる。
 *
 * 表紙・章扉・締め（family dark）は型の対象外（締めの見出しの枠だけ、同じ 2 行ぶんの高さに広げる）。それらの装飾は
 * プリセットが decos で持つ。
 * 色は不透明のみ（プレビューの読み口は半透明を描かない）。
 */
import type { LayoutDef, LayoutDecoDef, LayoutPhDef } from "./template-layout-library";
import { SLIDE_W } from "./template-writer";
import { titleBoxHeight } from "./title-fit";
import { boundsOf, insetInto } from "./template-finish";

export const CHROMES = ["band", "editorial", "sidebar", "card"] as const;
export type Chrome = (typeof CHROMES)[number];

const SLIDE_H = 7.5;
// 帯の型（band）での本文域の縦の範囲（内蔵ライブラリの実測: 本文は y=1.40〜7.25 に収まる）。
const SRC_TOP = 1.4;
const SRC_BOTTOM = 7.25;
// これより上にある見出し以外の枠（Content.1Body.Single+1Kicker のキッカー等）は動かさない。
const CONTENT_MIN_Y = 1.3;

const isHeader = (p: LayoutPhDef) => p.name === "SlideTitle.Header" || p.name === "SlideSubtitle.Header";
const isContent = (p: LayoutPhDef) => !isHeader(p) && p.type !== "sldNum" && p.y >= CONTENT_MIN_Y;

/** 本文域の線形写像（縦 [SRC_TOP,SRC_BOTTOM] → [top,bottom]、横 [l, SLIDE_W-l] → [left,right]）。 */
function mapContent(p: LayoutPhDef, l: number, top: number, bottom: number, left: number, right: number): LayoutPhDef {
  const ky = (bottom - top) / (SRC_BOTTOM - SRC_TOP);
  const kx = (right - left) / (SLIDE_W - 2 * l);
  const y = Math.max(top, top + (p.y - SRC_TOP) * ky);
  const x = Math.max(0, left + (p.x - l) * kx);
  // 特大の文字（KPI の数値など 40pt 超）は枠の幅の縮みに合わせて縮める（数値が 1 行に収まるように）。
  // 下限は 40pt（#695: KPI の値は 40pt 以上で目立たせる）。40pt 以下の見出し・本文は縮めない。
  const fontSize = kx < 1 && p.fontSize > 40 ? Math.max(40, Math.round(p.fontSize * kx)) : p.fontSize;
  return { ...p, x, y, w: Math.min(p.w * kx, SLIDE_W - x), h: Math.min(p.h * ky, SLIDE_H - y), fontSize };
}

/** 左右の余白（見出し枠の x。プリセットの marginIn が掛かった後の値）。 */
const marginOf = (def: LayoutDef) => def.placeholders.find((p) => p.name === "SlideTitle.Header")?.x ?? 0.8;

/**
 * 見出しの上に枠がある型（Content.1Body.Single+1Kicker: キッカー y=0.06・見出し y=0.36）では、帯の型の見出し
 * 位置 0.1 からのずれ（offset）だけ見出しを下げ、見出しより上の枠は見出しとの間隔を保って一緒に動かす。
 * そうしないと、見出しを y=0.26〜0.3 に置く editorial / card でキッカーと見出しが重なる（#837 で実測）。
 */
const BAND_TITLE_Y = 0.1;
const titleOffset = (def: LayoutDef) => Math.max(0, (def.placeholders.find((p) => p.name === "SlideTitle.Header")?.y ?? BAND_TITLE_Y) - BAND_TITLE_Y);
const isAboveTitle = (p: LayoutPhDef) => !isHeader(p) && p.type !== "sldNum" && p.y < CONTENT_MIN_Y;

const TITLE_LINES = 2;

/**
 * 見出しまわりの枠の置き場。`subY` は副題の上端（見出しの枠の下端）。見出しは下寄せ。
 * 見出しの上に枠がある型では、下寄せにすると 1 行の見出しが上の枠から離れるので、上の枠のすぐ下（`kickerTitleY`）から
 * 上寄せで置き、副題をその下に置く。
 */
function headerPlaced(def: LayoutDef, subY: number, kickerTitleY: number, extra: (p: LayoutPhDef) => Partial<LayoutPhDef>): { place: (p: LayoutPhDef) => LayoutPhDef | null; subY: number } {
  const off = titleOffset(def);
  const h = titleBoxHeight(def.placeholders.find((p) => p.name === "SlideTitle.Header")?.fontSize ?? 28, TITLE_LINES);
  const topY = kickerTitleY + off;
  const sub = off > 0 ? topY + h : subY;
  const place = (p: LayoutPhDef): LayoutPhDef | null => {
    if (p.name === "SlideTitle.Header") return { ...p, h, ...(off > 0 ? { y: topY } : { y: sub - h, anchor: "b" as const }), ...extra(p) };
    if (p.name === "SlideSubtitle.Header") return { ...p, y: sub, h: 0.3, ...extra(p) };
    if (isAboveTitle(p)) return { ...p, y: p.y + (kickerTitleY - BAND_TITLE_Y) };
    return null;
  };
  return { place, subY: sub };
}

function editorial(def: LayoutDef): LayoutDef {
  const l = marginOf(def);
  const off = titleOffset(def);
  const { place: head, subY } = headerPlaced(def, 1.03, 0.18, (p) => ({ color: p.name === "SlideTitle.Header" ? "bodyText" : "muted" }));
  const placeholders = def.placeholders.map((p): LayoutPhDef => head(p) ?? (isContent(p) ? mapContent(p, l, 1.7 + off, 6.82, l, SLIDE_W - l) : p));
  const decos: LayoutDecoDef[] = [
    { x: l, y: subY + (off > 0 ? 0.31 : 0.42), w: 0.55, h: 0.06, color: "accent" }, // 見出し下のアクセント罫線
    { x: l, y: 6.96, w: SLIDE_W - 2 * l, h: 0.012, color: "subtle" }, // フッター罫線
    ...(def.decos ?? []),
  ];
  return { ...def, noBand: true, placeholders, decos };
}

const PANEL_W = 3.3;
/** 帯の右に置く本文域の右端。 */
export const SIDEBAR_RIGHT = SLIDE_W - 0.5;
const SIDEBAR_TITLE_PT = 22; // 帯の中に 8 文字が 1 行で入る
function sidebar(def: LayoutDef): LayoutDef {
  const l = marginOf(def);
  const placeholders = def.placeholders.map((p): LayoutPhDef => {
    if (p.name === "SlideTitle.Header") return { ...p, x: 0.45, y: 1.25, w: PANEL_W - 0.6, h: 2.4, fontSize: Math.min(p.fontSize, SIDEBAR_TITLE_PT), color: "titleText" };
    if (p.name === "SlideSubtitle.Header") return { ...p, x: 0.45, y: 3.75, w: PANEL_W - 0.8, h: 1.2, color: "subtle" };
    // #1027: 見出しの上の枠（キッカー）も帯の中へ。線のすぐ上に下寄せで置く（2 行まで。12pt 以下の上端の枠は、本文でなく飾りの帯と読まれる）
    if (isAboveTitle(p)) return { ...p, x: 0.45, y: 0.34, w: PANEL_W - 0.8, h: 0.6, fontSize: 13, color: "subtle", anchor: "b" };
    return isContent(p) ? mapContent(p, l, 1.0, 6.95, PANEL_W + 0.5, SIDEBAR_RIGHT) : p;
  });
  const decos: LayoutDecoDef[] = [
    { x: 0, y: 0, w: PANEL_W, h: SLIDE_H, color: "background", kind: "panel" }, // 左の色帯
    { x: 0.45, y: 1.0, w: 0.6, h: 0.08, color: "accent" }, // 見出しの上のアクセント
    ...(def.decos ?? []),
  ];
  return { ...def, noBand: true, placeholders, decos };
}

/** x 方向に重なる枠をひとまとまり（列）にして、列ごとの外接矩形を返す。 */
export function contentColumns(phs: readonly LayoutPhDef[]): Array<{ x: number; y: number; w: number; h: number }> {
  const cols: Array<{ x0: number; x1: number; y0: number; y1: number }> = [];
  for (const p of [...phs].sort((a, b) => a.x - b.x)) {
    const last = cols[cols.length - 1];
    if (last && p.x < last.x1 - 0.01) {
      last.x1 = Math.max(last.x1, p.x + p.w);
      last.y0 = Math.min(last.y0, p.y);
      last.y1 = Math.max(last.y1, p.y + p.h);
    } else cols.push({ x0: p.x, x1: p.x + p.w, y0: p.y, y1: p.y + p.h });
  }
  return cols.map((c) => ({ x: c.x0, y: c.y0, w: c.x1 - c.x0, h: c.y1 - c.y0 }));
}

const CARD_GAP = 0.3;
/** カードどうしのすき間を CARD_GAP に詰め、その分を列の幅に回す（カードの内側の余白で狭くなる文と図を広げる）。比較は
 *  間に矢印が入るので詰めない。 */
function tightenColumns(def: LayoutDef, phs: readonly LayoutPhDef[], inColumn: (p: LayoutPhDef) => boolean): LayoutPhDef[] {
  const cols = def.name.startsWith("Compare.") ? [] : contentColumns(phs.filter(inColumn));
  if (cols.length < 2) return [...phs];
  const last = cols[cols.length - 1];
  const k = (last.x + last.w - cols[0].x - CARD_GAP * (cols.length - 1)) / cols.reduce((sum, c) => sum + c.w, 0);
  const starts = cols.map((_, i) => cols[0].x + cols.slice(0, i).reduce((x, c) => x + c.w * k + CARD_GAP, 0));
  return phs.map((p) => {
    const i = inColumn(p) ? cols.findIndex((c) => p.x >= c.x - 0.01 && p.x + p.w <= c.x + c.w + 0.01) : -1;
    return i < 0 ? p : { ...p, x: starts[i] + (p.x - cols[i].x) * k, w: p.w * k };
  });
}

function card(def: LayoutDef): LayoutDef {
  const l = marginOf(def);
  const { place: head } = headerPlaced(def, 1.0, 0.2, () => ({}));
  const wide = (p: LayoutPhDef) => p.w > 0.6 * (SLIDE_W - 2 * l);
  const mapped = def.placeholders.map((p): LayoutPhDef => head(p) ?? (isContent(p) ? mapContent(p, l, 1.6 + titleOffset(def), 7.0, l, SLIDE_W - l) : p));
  // 本文域の幅の 6 割を超える枠（結論帯・出典・全幅の本文）は列をまたぐので、列のまとまりとは別の 1 枚にする。
  // 結論帯（Callout.*）は本文と同じ幅でも 1 枚に分ける（いちばん伝えたい 1 文を、本文に埋もれさせない）。
  const placeholders = tightenColumns(def, mapped, (p) => isContent(p) && !wide(p))
    .map((p): LayoutPhDef => (p.name.startsWith("OptionLabel2") ? { ...p, color: "accent" } : p)); // 第2の強調色は灰色で、比べる片方だけが弱く見える
  const content = placeholders.filter(isContent);
  const callout = content.filter((p) => p.name.startsWith("Callout."));
  // 出典（Source.*）はカードに載せず、本文のカードのすぐ下に置く。
  const rest = content.filter((p) => !callout.includes(p) && !p.name.startsWith("Source."));
  const spanning = rest.filter(wide);
  const boxes = [
    ...(spanning.length && spanning.length < rest.length ? [...contentColumns(rest.filter((p) => !wide(p))), ...spanning.map((p) => boundsOf([p]))] : contentColumns(rest)),
    ...callout.map((p) => boundsOf([p])),
  ];
  // カードの端を題名の左端とそろえ、文字はカードの内側へ寄せる。
  const cards = boxes.map((c): LayoutDecoDef => ({ ...c, color: "canvas", radius: 0.1, kind: "card" }));
  const onCard = placeholders.map((p) => {
    const box = isContent(p) ? boxes.find((b) => p.x >= b.x - 0.01 && p.x + p.w <= b.x + b.w + 0.01 && p.y >= b.y - 0.01 && p.y + p.h <= b.y + b.h + 0.01) : undefined;
    return box ? insetInto(box, p) : p;
  });
  const edges = boxes.slice(boxes.length - callout.length).map((b): LayoutDecoDef => ({ ...b, w: 0.06, color: "accent" }));
  return { ...def, noBand: true, bg: "background", placeholders: onCard, decos: [...cards, ...edges, ...(def.decos ?? [])] };
}

/** 締めの見出しの枠を、下限の大きさで 2 行入る高さに広げる（上寄せのままなので 1 行の見え方は変わらない・#1014）。 */
function closingTitle(def: LayoutDef): LayoutDef {
  const title = def.name.startsWith("Closing.") ? def.placeholders.find((p) => p.idx === 15) : undefined;
  const h = title ? titleBoxHeight(title.fontSize, TITLE_LINES) : 0;
  if (!title || title.h >= h) return def;
  return { ...def, placeholders: def.placeholders.map((p) => (p === title ? { ...p, h } : p)) };
}

/** レイアウト 1 枚にデザインの型を掛ける。band は入力をそのまま返す。family dark は締めの見出しの高さだけ変える。 */
export function applyChrome(def: LayoutDef, chrome: Chrome): LayoutDef {
  if (chrome === "band") return def;
  if (def.family !== "light") return closingTitle(def);
  if (chrome === "editorial") return editorial(def);
  if (chrome === "sidebar") return sidebar(def);
  return card(def);
}
