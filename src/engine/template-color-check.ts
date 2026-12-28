/**
 * template-color-check.ts — 配色を替えたときに文字が読めなくなる枠を見つける（#860・純粋ロジック R2）。
 *
 * テンプレを 1 回読んで「文字色と、その下の塗り」の組（colorPairs）にしておき、色の写像（expandColorMap）を
 * 組に掛けて比を計算する。テンプレを作り直さずに判定できるので、色を選んでいる最中の警告と、読める候補色を
 * 探すことの両方に使える。作り直したテンプレから読んだ組と一致することはテストで固定する（R8）。
 * 基準は WCAG: 24pt 以上（太字は 18.66pt 以上）は 3:1、それ未満は 4.5:1。
 */
import { isSurface, unturn } from "./deco-line";
import type { DecoRect, LayoutInfo, PlaceholderInfo, TemplateData } from "./template-loader";
import { masterFor } from "./slide-masters";
import { contrastRatio } from "./layout-block-paint";
import { hexToOklch, hueGap, oklchToHex } from "./color-oklch";
import { expandColorMap, MIN_CHROMA, normalizeHex, shadesOf, type ColorMapEntry, type TemplateColors } from "./template-colors";

export interface ColorPair {
  layout: string;
  frame: string;
  text: string; // hex
  under: string[]; // 下の塗り（グラデーションは全部の停止色）
  min: number; // 必要な比
}
export interface ContrastIssue {
  layout: string;
  frame: string;
  text: string;
  under: string;
  ratio: number;
  min: number;
}

const stops = (css: string) => [...css.matchAll(/#([0-9A-Fa-f]{6})/g)].map((m) => m[1].toUpperCase());

function hit(d: DecoRect, atX: number, atY: number): boolean {
  if (d.path || !isSurface(d) || !d.color) return false; // 自由な形は、文字の下に来るかを枠だけでは決められない
  const [rx, ry] = [d.w / 2, d.h / 2];
  const { x, y } = unturn(d, atX, atY);
  if (d.prst === "ellipse") return ((x - d.x - rx) / rx) ** 2 + ((y - d.y - ry) / ry) ** 2 <= 1;
  return (!d.prst || /rect/i.test(d.prst)) && x >= d.x && x <= d.x + d.w && y >= d.y && y <= d.y + d.h;
}

/** 枠の中心の下にある塗り。画像の上は色が分からないので undefined（判定しない）。 */
function fillsUnder(tpl: TemplateData, l: LayoutInfo, p: PlaceholderInfo): string[] | undefined {
  if (p.badge) return [p.badge.fill];
  const { x, y, w, h } = p.style;
  const page = masterFor(tpl, l); // #99
  const d = [...page.masterDecorations, ...l.decorations].reverse().find((r) => hit(r, x + w / 2, y + h / 2));
  if (d) return d.gradient ? stops(d.gradient) : [d.color];
  if (l.backgroundImage) return undefined;
  if (l.backgroundGradient) return stops(l.backgroundGradient);
  if (l.background) return [l.background];
  if (page.masterBackgroundImage) return undefined;
  return page.masterBackgroundGradient ? stops(page.masterBackgroundGradient) : [page.masterBgColor];
}

/** 全レイアウトの文字の枠について、文字色と下の塗りの組を返す（画像の枠とスライド番号は除く）。 */
export function colorPairs(tpl: TemplateData): ColorPair[] {
  const out: ColorPair[] = [];
  for (const l of tpl.layouts) {
    for (const p of l.placeholders) {
      if (/^(pic|sldNum|dt|ftr)$/.test(p.type)) continue;
      const under = fillsUnder(tpl, l, p);
      if (!under?.length) continue;
      const large = p.style.fontSize >= 24 || (p.style.bold && p.style.fontSize >= 18.66);
      out.push({ layout: l.name, frame: p.name, text: (p.badge?.text ?? p.style.fontColor).toUpperCase(), under: under.map((c) => c.toUpperCase()), min: large ? 3 : 4.5 });
    }
  }
  return out;
}

const worst = (text: string, under: readonly string[]) =>
  under.map((u) => ({ under: u, ratio: contrastRatio(text, u) })).reduce((a, b) => (b.ratio < a.ratio ? b : a));

/** 写像を掛けると基準を下回り、しかも元より読みにくくなる枠（悪い順）。元から低い枠は責めない。 */
export function contrastIssues(pairs: readonly ColorPair[], map: ReadonlyMap<string, string>): ContrastIssue[] {
  const at = (c: string) => map.get(c) ?? c;
  const out: ContrastIssue[] = [];
  for (const p of pairs) {
    if (!map.has(p.text) && !p.under.some((u) => map.has(u))) continue;
    const text = at(p.text);
    const now = worst(text, p.under.map(at));
    if (now.ratio < p.min && now.ratio < worst(p.text, p.under).ratio) out.push({ layout: p.layout, frame: p.frame, text, under: now.under, ratio: now.ratio, min: p.min });
  }
  return out.sort((a, b) => a.ratio / a.min - b.ratio / b.min);
}

/** 色の候補の色相（青・青緑・緑・紫・赤・橙）。 */
const HUES = [250, 200, 155, 300, 25, 55];
const L_STEP = 0.02;

/** `to` に近い順に明るさを変え、`from` をその色にしても全部の文字が読める色を返す。無ければ undefined。
 *  `from` が複数なら全部を同じ色にする（#1198）。`others` は同時に掛ける他の色の置換。 */
export function readableColor(to: string, from: string | readonly string[], pairs: readonly ColorPair[], colors: TemplateColors, others: readonly ColorMapEntry[] = []): string | undefined {
  const o = hexToOklch(to);
  for (let i = 0; i * L_STEP <= 0.6; i++) {
    for (const sign of i ? [-1, 1] : [1]) {
      const l = o.l + sign * i * L_STEP;
      if (l < 0.15 || l > 0.95) continue;
      const hex = i ? oklchToHex({ ...o, l }) : to;
      if (contrastIssues(pairs, expandColorMap([...others, ...[from].flat().map((f) => ({ from: f, to: hex }))], colors)).length === 0) return hex;
    }
  }
  return undefined;
}

/** `from` の代わりに選べる候補（最大 5 色）。元と近い明るさ・鮮やかさで色相だけ替え、読める色に寄せる。 */
export function colorCandidates(from: string, pairs: readonly ColorPair[], colors: TemplateColors, also: readonly string[] = []): string[] {
  const o = hexToOklch(from);
  const chromatic = o.c >= MIN_CHROMA;
  const c = Math.min(0.16, Math.max(0.09, o.c));
  return HUES.filter((h) => !chromatic || hueGap(h, o.h) > 20)
    .map((h) => readableColor(oklchToHex({ l: o.l, c, h }), [from, ...also], pairs, colors))
    .filter((x): x is string => !!x)
    .slice(0, 5);
}

/** 塗りに使われている色ごとの面積（平方インチ・全レイアウトの合計。グラデーションは停止色で等分）。 */
function fillAreas(tpl: TemplateData): Map<string, number> {
  const out = new Map<string, number>();
  const add = (cs: readonly string[], area: number) => cs.forEach((c) => out.set(c.toUpperCase(), (out.get(c.toUpperCase()) ?? 0) + area / cs.length));
  for (const l of tpl.layouts) {
    if (l.backgroundGradient) add(stops(l.backgroundGradient), PAGE);
    else if (l.background && !l.backgroundImage) add([l.background], PAGE);
    for (const d of l.decorations) if (d.color && isSurface(d)) add(d.gradient ? stops(d.gradient) : [d.color], d.w * d.h);
  }
  return out;
}
const PAGE = 13.333 * 7.5;

/**
 * 2 つ目以降のマスターのアクセント色のうち、1 つ目と違うもの（#1198。画面のアクセントの欄が一緒に替える）。
 * どこかの配色表で別の役（文字・背景・ほかのアクセント）も持つ色は、替えるとその役の色まで変わるので含めない。
 */
function otherAccents({ slots, others = [] }: TemplateColors): string[] {
  const elsewhere = new Set([slots, ...others].flatMap((s) => Object.keys(s).filter((k) => k !== "accent1").map((k) => s[k])));
  return [...new Set(others.map((s) => s.accent1))].filter((c) => c && c !== slots.accent1 && !elsewhere.has(c));
}

/**
 * 画面で替えられる色。アクセントは配色表の accent1。帯・背景は、レイアウト 1 枚分以上の面を塗っている鮮やかな色
 * （配色表の dk2 を優先し、無ければ直書きの色で面積が最大のもの）。白・黒・灰の背景は替える対象にしない。
 */
export function editableColors(tpl: TemplateData, colors: TemplateColors): { accent?: string; panel?: string } {
  const { accent1: accent, dk2 } = colors.slots;
  const areas = fillAreas(tpl);
  const areaOf = (hex: string) => [hex, ...shadesOf(hex, colors)].reduce((sum, c) => sum + (areas.get(c) ?? 0), 0);
  const taken = new Set([...Object.values(colors.slots), ...[...(accent ? [accent] : []), ...otherAccents(colors)].flatMap((c) => [c, ...shadesOf(c, colors)])]);
  const panel = [...(dk2 && dk2 !== accent && areas.has(dk2) ? [dk2] : []), ...[...areas.keys()].filter((c) => !taken.has(c)).sort((a, b) => (areas.get(b) ?? 0) - (areas.get(a) ?? 0) || (a < b ? -1 : 1))]
    .find((c) => hexToOklch(c).c >= MIN_CHROMA && areaOf(c) >= PAGE);
  return { ...(accent ? { accent } : {}), ...(panel ? { panel } : {}) };
}

/** 調整の画面が開いたときに 1 回だけ読む、色まわりの情報。 */
export interface ColorChoices {
  colors: TemplateColors;
  pairs: ColorPair[];
  fields: { key: "accent" | "panel"; from: string; also?: string[]; candidates: string[] }[]; // also: `from` と一緒に替える色（ほかのマスターのアクセント）
}

export function colorChoices(tpl: TemplateData, colors: TemplateColors): ColorChoices {
  const pairs = colorPairs(tpl);
  const editable = editableColors(tpl, colors);
  const fields = (["accent", "panel"] as const).flatMap((key) => {
    const from = editable[key];
    const also = key === "accent" ? otherAccents(colors) : [];
    return from ? [{ key, from, ...(also.length ? { also } : {}), candidates: colorCandidates(from, pairs, colors, also) }] : [];
  });
  return { colors, pairs, fields };
}

export type ColorInputs = Partial<Record<"accent" | "panel", string>>; // 画面で入力中の文字列（"" / 無し＝元のまま）

/** 画面の入力 → レシピの組。読めない途中の入力と、元と同じ色は含めない。 */
export function chosenColors(c: ColorChoices | undefined, inputs: ColorInputs): ColorMapEntry[] {
  return (c?.fields ?? []).flatMap(({ key, from, also = [] }) => {
    const to = normalizeHex(inputs[key] ?? "");
    return to && to !== from ? [from, ...also].filter((f) => f !== to).map((f) => ({ from: f, to })) : [];
  });
}

/** 選んだ色のまま読みにくくなる枠。 */
export const choiceIssues = (c: ColorChoices, chosen: readonly ColorMapEntry[]) => contrastIssues(c.pairs, expandColorMap(chosen, c.colors));

/** 選んだ色を、文字が読める明るさに寄せる（色相は変えない）。1 色ずつ順に試し、だめなら undefined。 */
export function makeReadable(c: ColorChoices, chosen: readonly ColorMapEntry[]): ColorMapEntry[] | undefined {
  for (const { from, also = [] } of [...c.fields].reverse()) {
    const now = chosen.find((e) => e.from === from);
    if (!now) continue;
    const all = [from, ...also];
    const others = chosen.filter((e) => !all.includes(e.from));
    const to = readableColor(now.to, all, c.pairs, c.colors, others);
    if (to) return chosen.map((e) => (all.includes(e.from) ? { from: e.from, to } : e));
  }
  return undefined;
}
