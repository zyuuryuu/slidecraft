/**
 * template-colors.ts — #860「テンプレ調整」の配色置換（純粋ロジック R2・adjustTemplate の 1 段）。
 *
 * レシピは「元の色 → 新しい色」の組。テンプレの色は 3 か所に書かれる: theme の配色表（clrScheme）、
 * master／レイアウトに直書きされた srgbClr、配色表を名前で引く schemeClr。前の 2 つを hex で引いて置き換える
 * （schemeClr は配色表が変わるので自動で追随する）。
 *
 * 元の色の「濃淡」も一緒に動かす: 内蔵テンプレの帯やボタンは、アクセント色より少し明るい色と暗い色の
 * グラデーションで塗られている。アクセントだけ替えると、青い見出しの横にオレンジの帯が残る。色相・明るさ・
 * 鮮やかさが近い直書きの色を濃淡とみなし、OKLCH 上で同じ明暗の差を保ったまま新しい色へ寄せる。
 * 配色表に載っている色（アクセント 2 など）は独立した色なので、指定されない限り動かさない。
 */
import type JSZip from "jszip";
import { loadZipSafe, readEntryString, ZIP_LIMITS } from "./zip-safe";
import { masterThemes } from "./slide-masters";
import { hexToOklch, hueGap, oklchToHex } from "./color-oklch";

export interface ColorMapEntry {
  from: string; // hex（# の有無・大小は問わない）
  to: string;
}

const HEX = /^#?([0-9A-Fa-f]{6})$/;
/** "#1a2b3c" / "1A2B3C" → "1A2B3C"。6 桁の 16 進でなければ undefined。 */
export const normalizeHex = (s: string): string | undefined => s.trim().match(HEX)?.[1].toUpperCase();

/** 検証済みの写像。同じ色への置換は落とす。hex として読めない値は throw（黙って無視しない）。 */
export function colorEntries(entries: readonly ColorMapEntry[] | undefined): Map<string, string> {
  const m = new Map<string, string>();
  for (const e of entries ?? []) {
    const [from, to] = [normalizeHex(e.from), normalizeHex(e.to)];
    if (!from || !to) throw new RangeError(`colors: 6 桁の 16 進で指定してください: ${from ? e.to : e.from}`);
    if (from !== to && !m.has(from)) m.set(from, to);
  }
  return m;
}

const CLR_SCHEME = /<(\w+:)?clrScheme\b[\s\S]*?<\/\1clrScheme>/;
const SRGB = /(<(?:\w+:)?srgbClr\b[^>]*?\bval=")([0-9A-Fa-f]{6})(")/g;
const SYS = /<(\w+:)?sysClr\b[^>]*?\blastClr="([0-9A-Fa-f]{6})"[^>]*?(\/?)>/g;

/** テンプレが使っている色。`slots` は 1 つ目のマスターの配色表（accent1 など → hex）、`literals` は直書きの色。 */
export interface TemplateColors {
  slots: Record<string, string>;
  others?: Record<string, string>[]; // 2 つ目以降のマスターの配色表（#1198。マスターが 1 つなら無い）
  literals: ReadonlySet<string>;
}

const PART = /^ppt\/(theme\/theme|slideMasters\/slideMaster|slideLayouts\/slideLayout)\d+\.xml$/;
/** 色を持つ part（theme・master・レイアウト）を名前順に。 */
export const colorParts = (zip: JSZip) => Object.keys(zip.files).filter((p) => PART.test(p)).sort();

/** 1 つの theme の配色表の色を読む。 */
function schemeSlots(themeXml: string): Record<string, string> {
  const slots: Record<string, string> = {};
  const scheme = themeXml.match(CLR_SCHEME)?.[0] ?? "";
  for (const m of scheme.matchAll(/<(?:\w+:)?(dk1|lt1|dk2|lt2|accent[1-6]|hlink|folHlink)>([\s\S]*?)<\/(?:\w+:)?\1>/g)) {
    const hex = m[2].match(/\blastClr="([0-9A-Fa-f]{6})"/)?.[1] ?? m[2].match(/\bval="([0-9A-Fa-f]{6})"/)?.[1];
    if (hex) slots[m[1]] = hex.toUpperCase();
  }
  return slots;
}

export async function templateColorsOf(zip: JSZip): Promise<TemplateColors> {
  const [slots = {}, ...others] = await Promise.all((await masterThemes(zip)).map(async (p) => schemeSlots(await readEntryString(zip, p, ZIP_LIMITS.xmlEntry))));
  const literals = new Set<string>();
  for (const path of colorParts(zip)) {
    const xml = await readEntryString(zip, path, ZIP_LIMITS.xmlEntry);
    for (const m of xml.replace(CLR_SCHEME, "").matchAll(SRGB)) literals.add(m[2].toUpperCase());
  }
  return { slots, ...(others.length ? { others } : {}), literals };
}

export async function readTemplateColors(bytes: ArrayBuffer | Uint8Array): Promise<TemplateColors> {
  return templateColorsOf(await loadZipSafe(bytes, { maxInputBytes: ZIP_LIMITS.templatePptx }));
}

/** 色とみなす鮮やかさの下限（これより低い色は無彩色で、色相に意味がない）。 */
export const MIN_CHROMA = 0.04;
const HUE_RANGE = 25; // 濃淡とみなす色相の差（度）
const CHROMA_SHARE = [0.5, 1.5]; // 濃淡とみなす鮮やかさの範囲（元の色に対する比）
const LIGHT_RANGE = 0.2; // 濃淡とみなす明るさの差。青いアクセントと紺の背景のような別の色を巻き込まない

/** `from` の濃淡（直書きの色のうち、配色表に無く、色相・明るさ・鮮やかさが近いもの）。 */
export function shadesOf(from: string, colors: TemplateColors): string[] {
  const base = hexToOklch(from);
  if (base.c < MIN_CHROMA) return [];
  const slots = new Set([colors.slots, ...(colors.others ?? [])].flatMap((s) => Object.values(s)));
  return [...colors.literals].sort().filter((hex) => {
    if (hex === from || slots.has(hex)) return false;
    const o = hexToOklch(hex);
    const share = o.c / base.c;
    return share >= CHROMA_SHARE[0] && share <= CHROMA_SHARE[1] && Math.abs(o.l - base.l) <= LIGHT_RANGE && hueGap(o.h, base.h) <= HUE_RANGE;
  });
}

/** 濃淡 `shade` を、`from` → `to` と同じ動き（明るさの差と鮮やかさの比をできるだけ保つ。色相は新しい色にそろえる: 差を保つと、橙→黄の濃淡が青→紫に化ける）で移す。 */
function moveShade(shade: string, from: string, to: string): string {
  const [s, f, t] = [shade, from, to].map(hexToOklch);
  const gray = t.c < 0.01;
  // 新しい色が元より白（黒）に近いときは、残りの余白に合わせて差を縮める（濃淡が白や黒に潰れない）。
  const room = (l: number) => Math.max(0, s.l > f.l ? 0.97 - l : l - 0.1);
  const d = (s.l - f.l) * Math.min(1, room(t.l) / Math.max(room(f.l), 0.01));
  return oklchToHex({ l: t.l + d, c: gray ? t.c : t.c * (s.c / f.c), h: t.h });
}

/** レシピの組 → 実際に置き換える写像（指定された色＋その濃淡）。濃淡が複数の色に当てはまれば色相の近い方。 */
export function expandColorMap(entries: readonly ColorMapEntry[] | undefined, colors: TemplateColors): Map<string, string> {
  const named = colorEntries(entries);
  const out = new Map(named);
  const best = new Map<string, number>();
  for (const [from, to] of named) {
    for (const shade of shadesOf(from, colors)) {
      if (named.has(shade)) continue;
      const gap = hueGap(hexToOklch(shade).h, hexToOklch(from).h);
      if (gap >= (best.get(shade) ?? Infinity)) continue;
      best.set(shade, gap);
      out.set(shade, moveShade(shade, from, to));
    }
  }
  return out;
}

/** 1 つの part の色を写像で置き換える（配色表の sysClr は、置き換わるときだけ srgbClr に書き直す）。 */
export function rewriteColors(xml: string, map: ReadonlyMap<string, string>): string {
  if (map.size === 0) return xml;
  const srgb = xml.replace(SRGB, (all, a: string, hex: string, b: string) => {
    const to = map.get(hex.toUpperCase());
    return to ? `${a}${to}${b}` : all;
  });
  return srgb.replace(CLR_SCHEME, (scheme) =>
    scheme.replace(SYS, (all, ns: string | undefined, hex: string, close: string) => {
      const to = map.get(hex.toUpperCase());
      return to && close ? `<${ns ?? ""}srgbClr val="${to}"/>` : all;
    }));
}
