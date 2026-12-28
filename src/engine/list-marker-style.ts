/**
 * list-marker-style.ts — 箇条書きの段（lvl1〜4）ごとの、行頭記号と文字の色・太さ。プレビュー専用: PPTX では
 * PowerPoint がテンプレートから受け継ぐので、書き出しは何も書かない（R7）。
 *
 * 段どうしは受け継がない（lvl2 に記号が無ければ、lvl1 の記号でなく「記号なし」）。同じ段の中では、記号・記号の書体・
 * 色・大きさを別々に、マスターの bodyStyle → マスターの枠 → レイアウトの枠の順に受け継ぐ。純粋（R2）。
 */
import type { Paragraph } from "./slide-schema";
import { orderedNumbers } from "./list-markers";
import { parseColorRef, resolveColor } from "./ooxml-resolve";

export interface LevelMark {
  /** 記号の文字（テンプレートに書かれたまま）。"" ＝ 記号なし。undefined ＝ 書いていない（これも記号なし）。 */
  char?: string;
  font?: string; // <a:buFont>。Wingdings などは文字の意味が違う（markGlyph が読み替える）
  auto?: string; // <a:buAutoNum> の type。この段の項目は番号になる
  color?: string; // <a:buClr>（hex）。undefined ＝ 文字と同じ
  size?: { em: number } | { pt: number }; // <a:buSzPct> / <a:buSzPts>
  textColor?: string; // 段の文字の色（hex）
  bold?: boolean;
}

/** 記号用の書体の文字 → 同じ形の Unicode の文字。表に無い文字は「•」（別の文字に見えるより、ただの点のほうがよい）。 */
const SYMBOLS: Record<string, Record<number, string>> = {
  wingdings: {
    0x46: "☞", 0x6c: "●", 0x6d: "❍", 0x6e: "■", 0x6f: "□", 0x70: "□", 0x71: "❑", 0x72: "❒", 0x73: "◆", 0x74: "◆", 0x75: "◆", 0x76: "❖", 0x77: "◆",
    0x9f: "•", 0x9e: "·", 0xa1: "○", 0xa4: "◉", 0xa5: "◎", 0xa7: "▪", 0xa8: "□", 0xab: "★", 0xd8: "➢", 0xe0: "→", 0xe8: "➔", 0xf0: "⇨",
    0xfb: "✗", 0xfc: "✓", 0xfd: "☒", 0xfe: "☑",
  },
  "wingdings 3": { 0x75: "▶", 0x7d: "▶" },
  symbol: { 0xb7: "•", 0x2d: "−", 0xae: "→", 0xde: "⇒" },
};

/** 描く記号の文字。"" ＝ 記号なし。 */
export function markGlyph(mark: LevelMark | undefined): string {
  const char = mark?.char ?? "";
  const font = mark?.font?.toLowerCase() ?? "";
  if (!char || !(font in SYMBOLS || /^(wingdings|webdings)/.test(font))) return char;
  // 記号用の書体の文字は、そのままの番号でも、U+F000 台の番号でも書かれる。
  const code = char.codePointAt(0)!;
  return SYMBOLS[font]?.[code >= 0xf000 && code <= 0xf0ff ? code - 0xf000 : code] ?? "•";
}

/** 日本語の書体の ■●◆ は全角いっぱいに描かれ、Wingdings の同じ記号（実物の PowerPoint で約 7 割の幅）より大きい。 */
const FULL_WIDTH = /^[■□●○◆◉◎]$/;
const FULL_WIDTH_SCALE = 0.7;

/** 記号を描く大きさ。テンプレートの指定（buSzPct / buSzPts）に、読み替えた文字の大きさの差を掛ける。undefined ＝ 文字と同じ。 */
export function markSize(mark: LevelMark | undefined): LevelMark["size"] {
  const glyph = markGlyph(mark);
  const scale = glyph !== mark?.char && FULL_WIDTH.test(glyph) ? FULL_WIDTH_SCALE : 1;
  const size = mark?.size;
  if (scale === 1) return size;
  return size && "pt" in size ? { pt: size.pt * scale } : { em: Math.round((size?.em ?? 1) * scale * 100) / 100 };
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescapeXml = (s: string) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex?: string, dec?: string, name?: string) =>
    name ? ENTITIES[name] ?? all : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec)));

/** 段の要素の中の、文字の体裁より前（記号の指定があるところ）と、文字の体裁。 */
function levelBlock(xml: string, n: number): { list: string; run: string } {
  const block = xml.match(new RegExp(`<a:lvl${n}pPr\\b[^>]*/>|<a:lvl${n}pPr\\b[\\s\\S]*?</a:lvl${n}pPr>`))?.[0] ?? "";
  const at = block.search(/<a:defRPr\b/);
  return at < 0 ? { list: block, run: "" } : { list: block.slice(0, at), run: block.slice(at) };
}

const fillColor = (run: string, theme: Record<string, string>) =>
  resolveColor(parseColorRef(run.replace(/<a:ln\b[\s\S]*?<\/a:ln>/, "").match(/<a:solidFill>[\s\S]*?<\/a:solidFill>/)?.[0] ?? ""), { theme });

/** 1 段目の文字の色。記号の色（buClr）は見ない。 */
export const level1TextColor = (xml: string, theme: Record<string, string>): string | undefined => fillColor(levelBlock(xml, 1).run, theme);

/** 記号の色の指定を除いた XML（「最初に出てくる色」を文字の色とみなす読み取りが、記号の色を拾わないように）。 */
export const withoutMarkColor = (xml: string): string => xml.replace(/<a:buClr>[\s\S]*?<\/a:buClr>/g, "");

function kindOf(list: string): Pick<LevelMark, "char" | "auto"> | undefined {
  if (/<a:buNone\b/.test(list)) return { char: "", auto: undefined };
  const char = list.match(/<a:buChar\b[^>]*\bchar="([^"]+)"/)?.[1];
  if (char) return { char: unescapeXml(char), auto: undefined };
  const auto = list.match(/<a:buAutoNum\b[^>]*\btype="(\w+)"/)?.[1];
  if (auto) return { char: "", auto };
  return /<a:buBlip>/.test(list) ? { char: "•", auto: undefined } : undefined; // 画像の記号は点で代える
}

function sizeOf(list: string): LevelMark["size"] {
  const pct = list.match(/<a:buSzPct\b[^>]*\bval="(\d+)(%?)"/);
  if (pct) return { em: Number(pct[1]) / (pct[2] ? 100 : 100000) };
  const pts = list.match(/<a:buSzPts\b[^>]*\bval="(\d+)"/)?.[1];
  return pts ? { pt: Number(pts) / 100 } : undefined;
}

/** lstStyle の形の XML（master の bodyStyle・枠の lstStyle）から lvl1〜4 を読む。`base` ＝ 継承元。 */
export function parseLevelMarks(xml: string, theme: Record<string, string>, base?: readonly LevelMark[]): LevelMark[] {
  return [1, 2, 3, 4].map((n, i) => {
    const { list, run } = levelBlock(xml, n);
    const from = base?.[i];
    const bold = run.match(/^<a:defRPr\b[^>]*\bb="(\w+)"/)?.[1];
    const buClr = list.match(/<a:buClr>[\s\S]*?<\/a:buClr>/)?.[0];
    return {
      ...(kindOf(list) ?? { char: from?.char, auto: from?.auto }),
      font: /<a:buFontTx\b/.test(list) ? undefined : list.match(/<a:buFont\b[^>]*\btypeface="([^"]+)"/)?.[1] ?? from?.font,
      color: /<a:buClrTx\b/.test(list) ? undefined : (buClr && resolveColor(parseColorRef(buClr), { theme })) || from?.color,
      size: /<a:buSzTx\b/.test(list) ? undefined : sizeOf(list) ?? from?.size,
      textColor: fillColor(run, theme) ?? from?.textColor,
      bold: bold === undefined ? from?.bold : bold === "1" || bold === "true",
    };
  });
}

const alpha = (n: number) => String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.ceil(n / 26));
const roman = (n: number) => ([[10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]] as const)
  .reduce(({ s, left }, [v, r]) => ({ s: s + r.repeat(Math.floor(left / v)), left: left % v }), { s: "", left: n }).s;

/** テンプレートの番号の形（buAutoNum の type）で書いた番号。原稿の `1.` の項目は常に arabicPeriod。 */
export function autoNumber(n: number, type = "arabicPeriod"): string {
  if (type.startsWith("circleNum") && n <= 20) return String.fromCodePoint(0x2460 + n - 1);
  const body = type.startsWith("alpha") ? alpha(n) : type.startsWith("roman") ? roman(n) : String(n);
  const cased = /^(alpha|roman)Uc/.test(type) ? body.toUpperCase() : body;
  if (type.endsWith("ParenBoth")) return `(${cased})`;
  return cased + (type.endsWith("ParenR") ? ")" : type.endsWith("Plain") ? "" : ".");
}

/** 各段落の行頭に描く文字。"" ＝ 何も描かない。`marks` が無いときは、どの段も `glyph`。 */
export function markerTexts(paragraphs: readonly Paragraph[], marks: readonly LevelMark[] | undefined, glyph: string): string[] {
  const autoOf = (p: Paragraph) => (p.bullet && !p.ordered ? marks?.[p.level ?? 0]?.auto : undefined);
  const numbers = orderedNumbers(paragraphs.map((p) => (autoOf(p) ? { ...p, ordered: true } : p)));
  return paragraphs.map((p, i) => {
    if (!p.bullet) return "";
    if (numbers[i] > 0) return autoNumber(numbers[i], autoOf(p));
    return marks && p.level ? markGlyph(marks[p.level]) : glyph;
  });
}
