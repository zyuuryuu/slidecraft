/**
 * text-measure.ts — how wide PowerPoint sets a character of a theme typeface (#884). Pure (R2).
 *
 * The shared estimate (draw-target.estTextWidth) counts every non-CJK character as 0.55em. English set in a
 * real typeface averages 0.40–0.55em and differs per letter, so a paragraph PowerPoint wraps by itself (a
 * ```layout block's, #881) broke at other words in the preview. Here a character's width comes from the
 * typeface's own advance widths (latin-widths.ts). estTextWidth stays as it is for the diagrams (R5): their
 * boxes are sized by it, and their labels are not one flowing paragraph.
 *
 * Unknown typeface → undefined, and the caller keeps the shared estimate. CJK characters stay 1em in every face.
 */
import { isCjkCode } from "./draw-target";
import { LATIN_WIDTHS } from "./latin-widths";

/** A character's advance width in em. */
export type FaceAdvance = (ch: string) => number;

/** Width of a character no table has (symbols, other scripts) — the shared estimate's. */
const OTHER_EM = 0.55;

/** Typeface name (normalised: NFKC, lower case, no spaces) → its row in LATIN_WIDTHS. */
const ALIASES: Record<string, string> = {
  liberationsans: "arial", helvetica: "arial", carlito: "calibri", calibrilight: "calibri", caladea: "cambria",
  timesnewroman: "times", liberationserif: "times", gelasio: "georgia", selawik: "segoeui",
  yugothicui: "segoeui", "游ゴシックui": "segoeui",
  yugothicmedium: "yugothic", "游ゴシック": "yugothic", "游ゴシックmedium": "yugothic", "游ゴシック体": "yugothic",
  "游ゴシックlight": "yugothiclight", "游明朝": "yumincho",
  meiryoui: "meiryo", "メイリオ": "meiryo", "mspゴシック": "mspgothic",
};
/** Bold rows that are not `<row>-b`. */
const BOLD: Record<string, string> = { segoeuilight: "segoeui-b", yugothiclight: "yugothic-b" };

const parsed = new Map<string, number[]>();
function row(key: string): number[] | undefined {
  const src = LATIN_WIDTHS[key];
  if (!src) return undefined;
  let r = parsed.get(key);
  if (!r) parsed.set(key, (r = src.split(" ").map((n) => Number(n) / 1000)));
  return r;
}

/** The advance widths of a typeface at a weight, or undefined when its widths are not known. A face without a
 *  bold of its own (MS PGothic, Arial Black) is emboldened by PowerPoint at the same widths. */
export function faceAdvance(typeface: string | undefined, bold = false): FaceAdvance | undefined {
  if (!typeface) return undefined;
  const name = typeface.normalize("NFKC").toLowerCase().replace(/[\s-]+/g, "");
  const key = ALIASES[name] ?? name;
  const boldKey = /^(yugothicui|游ゴシックui)$/.test(name) ? "yugothicui-b" : BOLD[key] ?? `${key}-b`;
  const w = (bold ? row(boldKey) : undefined) ?? row(key);
  if (!w) return undefined;
  return (ch) => {
    const code = ch.charCodeAt(0);
    if (isCjkCode(code)) return 1;
    const c = code < 0x7f ? code : ch.normalize("NFD").charCodeAt(0); // é is as wide as e
    return w[c - 0x20] ?? OTHER_EM;
  };
}
