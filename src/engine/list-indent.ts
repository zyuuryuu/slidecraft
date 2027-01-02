/**
 * list-indent.ts — 段落の字下げと間隔（#954）。プレビュー・書き出し・溢れの見積もりが同じ値を読む（R8）。
 *
 * PowerPoint では本文の段落が master / layout の `<a:lvlNpPr>` から marL（本文の左端）・indent（1 行目の
 * ずれ。負＝記号を左へ吊り下げる）・spcBef / spcAft（段落の前後のあき）を受け継ぐ。プレビューがこれを
 * 読まないと 1 行に入る字数と全体の高さが変わり、「プレビューでは収まるのに PPTX でははみ出す」になる。
 *
 * テンプレが marL / indent を書いていない段（内蔵テンプレの lvl1 など）は、省略時の扱いがソフトによって違う
 * おそれがある。そこで箇条書きには DEFAULT_MARL_PT の吊り下げを、書き出しで段落に明示する。
 *
 * 純粋（R2）。
 */
import type { Paragraph } from "./slide-schema";
import { nestedLevelIndentPt } from "./nested-level-font";
import { orderedNumbers, type DrawnParagraph } from "./list-markers";

const EMU_PER_PT = 12700;
/** 省略時の吊り下げ幅（27pt = 342900 EMU）。Office の旧来の既定・OOXML 仕様の既定値と同じ幅。 */
export const DEFAULT_MARL_PT = 27;
/** 番号（`1.`）と文字の間に最低限要る幅。 */
const NUMBER_MIN_PT = 18;
/** `<a:spcPct>` の基準にする 1 行の高さ（em）。template-catalog.placeholderFitBox と同じ。 */
const LINE_EM = 1.2;

/** 1 つの段（lvl1〜4）の、テンプレが明示した値。undefined ＝ 書いていない。 */
export interface LevelSpacing {
  marL?: number; // pt
  indent?: number; // pt（負＝吊り下げ）
  before?: { pt: number } | { lines: number };
  after?: { pt: number } | { lines: number };
  line?: number; // 行間の倍率（`<a:lnSpc>` の spcPct。1 ＝ 100%）。Alledito が作ったテンプレだけで読む（#977）
  spread?: number; // 項目の少ないスライドで、段落の前のあきに掛ける倍率（body-balance がスライドごとに決める・先頭の要素だけが持つ）
}

/** 描画に使う、1 段落ぶんの確定値（pt）。 */
export interface ParagraphIndent {
  marL: number;
  indent: number;
}

function gap(block: string, tag: "spcBef" | "spcAft"): LevelSpacing["before"] {
  const inner = block.match(new RegExp(`<a:${tag}>([\\s\\S]*?)</a:${tag}>`))?.[1];
  const pts = inner?.match(/<a:spcPts\b[^>]*\bval="(\d+)"/)?.[1];
  if (pts) return { pt: Number(pts) / 100 };
  const pct = inner?.match(/<a:spcPct\b[^>]*\bval="(\d+)%?"/)?.[1];
  return pct ? { lines: Number(pct) / 100000 } : undefined;
}

function lineSpacing(block: string): number | undefined {
  const pct = block.match(/<a:lnSpc>\s*<a:spcPct\b[^>]*\bval="(\d+)%?"/)?.[1];
  return pct ? Number(pct) / 100000 : undefined;
}

/**
 * 行間の倍率を外した写し（#977）。社外のテンプレは、行間を読むと溢れの見積もりが変わる（会社の資料の警告が
 * 変わる）ので、Alledito が作ったテンプレ以外ではこれまでどおり 100% とみなす。
 */
export const withoutLineSpacing = (levels: readonly LevelSpacing[]): LevelSpacing[] => levels.map((l) => ({ ...l, line: undefined }));

/** 段落の行間の倍率（書いていなければ 1）。 */
export const lineFactor = (p: Paragraph, levels: readonly LevelSpacing[] | undefined): number => levels?.[levelOf(p)]?.line ?? 1;

/** 枠の本文（lvl1）の行間の倍率。 */
export const baseLineFactor = (levels: readonly LevelSpacing[] | undefined): number => levels?.[0]?.line ?? 1;

/** lstStyle の形の XML（master の bodyStyle・枠の lstStyle）から lvl1〜4 の値を読む。`base` ＝ 継承元。 */
export function parseLevelSpacing(xml: string, base?: readonly LevelSpacing[]): LevelSpacing[] {
  return [1, 2, 3, 4].map((n, i) => {
    const block = xml.match(new RegExp(`<a:lvl${n}pPr\\b[^>]*/>|<a:lvl${n}pPr\\b[\\s\\S]*?</a:lvl${n}pPr>`))?.[0] ?? "";
    const open = block.match(/^<[^>]*>/)?.[0] ?? "";
    const attr = (name: string) => {
      const v = open.match(new RegExp(`\\b${name}="(-?\\d+)"`))?.[1];
      return v === undefined ? undefined : Number(v) / EMU_PER_PT;
    };
    return {
      marL: attr("marL") ?? base?.[i]?.marL,
      indent: attr("indent") ?? base?.[i]?.indent,
      before: gap(block, "spcBef") ?? base?.[i]?.before,
      after: gap(block, "spcAft") ?? base?.[i]?.after,
      line: lineSpacing(block) ?? base?.[i]?.line,
    };
  });
}

const levelOf = (p: Paragraph) => (p.bullet ? (p.level ?? 0) : 0);

/** 記号なしの段（吊り下げが無い）に置いた番号。そのままでは番号と文字がくっつき、2 行目が番号の下へ戻るので、PowerPoint の
 *  「段落番号」ボタンと同じく、番号の分だけ文字を右へ寄せる。 */
const needsRoomForNumber = (p: Paragraph, own: LevelSpacing | undefined): boolean => !!p.ordered && own?.indent !== undefined && own.indent >= 0;

/** 番号の幅（em）: 数字 1 つ、終わりの点、文との間。 */
const DIGIT_EM = 0.56, DOT_EM = 0.28, NUMBER_GAP_EM = 0.45;

/**
 * #1350: 番号に要る幅を段落に付けた写し。1 つの枠の同じ段の番号は、いちばん大きい番号の幅にそろえる（文の左端がそろう）。
 * 番号が無いか、どの番号もテンプレートの字下げに入るときは、同じ配列を返す。
 */
export function withNumberRoom(paragraphs: readonly Paragraph[], style: { fontSize: number; levelFontSizes?: readonly (number | undefined)[]; levelSpacing?: readonly LevelSpacing[] }): Paragraph[] {
  const list = paragraphs as Paragraph[];
  if (!list.some((p) => p.ordered)) return list;
  const rooms: number[] = [];
  orderedNumbers(list).forEach((n, i) => {
    if (!n) return;
    const level = levelOf(list[i]);
    const pt = (level ? style.levelFontSizes?.[level - 1] : undefined) ?? style.fontSize;
    rooms[level] = Math.max(rooms[level] ?? 0, (String(n).length * DIGIT_EM + DOT_EM + NUMBER_GAP_EM) * pt);
  });
  const narrow = (p: Paragraph) => !!p.ordered && -ownIndent(p, style.levelSpacing).indent < rooms[levelOf(p)];
  return list.some(narrow) ? list.map((p): DrawnParagraph => (narrow(p) ? { ...p, numberRoom: rooms[levelOf(p)] } : p)) : list;
}

/** 段落の左端と 1 行目のずれ（pt）。記号の無い段落は常に 0（書き出しも 0 を明示する）。番号に要る幅（withNumberRoom）に
 *  足りない字下げは、番号の左端を動かさずに、文を右へ寄せて広げる。 */
export function paragraphIndent(p: DrawnParagraph, levels: readonly LevelSpacing[] | undefined): ParagraphIndent {
  const { marL, indent } = ownIndent(p, levels);
  const more = (p.numberRoom ?? 0) + indent;
  return p.numberRoom && more > 0 ? { marL: marL + more, indent: -p.numberRoom } : { marL, indent };
}

/** テンプレートの字下げのままの値。 */
function ownIndent(p: Paragraph, levels: readonly LevelSpacing[] | undefined): ParagraphIndent {
  if (!p.bullet) return { marL: 0, indent: 0 };
  const level = levelOf(p);
  const own = levels?.[level];
  const base = levels?.[0]?.marL ?? DEFAULT_MARL_PT;
  // 吊り下げが本文の左端を超えると記号が枠の外へ出るので、marL までに抑える。
  const marL = own?.marL ?? base + nestedLevelIndentPt(level);
  if (needsRoomForNumber(p, own)) {
    // 1 つ下の段の文字より右に出ると、段が逆に見える。番号が入る幅があれば、その段の文字の左端にそろえる。
    const below = (levels?.[level + 1]?.marL ?? Infinity) - marL;
    const room = below >= NUMBER_MIN_PT ? Math.min(below, DEFAULT_MARL_PT) : DEFAULT_MARL_PT;
    return { marL: marL + room, indent: -room };
  }
  return { marL, indent: own?.indent ?? -Math.min(marL, DEFAULT_MARL_PT) };
}

/** 書き出す `<a:pPr>` の字下げ属性。テンプレから正しく受け継げるときは空（段落に固定しない・R7）。 */
export function indentAttrs(p: DrawnParagraph, levels: readonly LevelSpacing[] | undefined): string {
  if (!levels) return "";
  const own = levels[levelOf(p)];
  if (!p.bullet) return own?.marL || own?.indent ? ` marL="0" indent="0"` : "";
  if (own?.marL !== undefined && own.indent !== undefined && !p.numberRoom && !needsRoomForNumber(p, own)) return "";
  const { marL, indent } = paragraphIndent(p, levels);
  return ` marL="${Math.round(marL * EMU_PER_PT)}" indent="${Math.round(indent * EMU_PER_PT)}"`;
}

const gapPt = (g: LevelSpacing["before"], fontPt: number) => (!g ? 0 : "pt" in g ? g.pt : g.lines * fontPt * LINE_EM);

/** 小見出しのすぐ下は、広げる分をこの割合に抑える（見出しが、その中身より上の項目に属して見えないように）。 */
const AFTER_HEADING = 1 / 3;

const isBlank = (p: Paragraph) => p.segments.every((s) => !s.text.trim());

/** 段落 `i` の前のあきに掛ける倍率。空行の前後は、空行そのものが間になっているので広げない。 */
const spreadAt = (paragraphs: readonly Paragraph[], i: number, levels: readonly LevelSpacing[] | undefined): number => {
  const k = i === 0 || isBlank(paragraphs[i]) || isBlank(paragraphs[i - 1]) ? 1 : levels?.[0]?.spread ?? 1;
  return i > 0 && paragraphs[i - 1].heading ? 1 + (k - 1) * AFTER_HEADING : k;
};

/** 段落 `i` の上のあき（pt）＝前の段落の spcAft ＋ この段落の spcBef。枠の先頭の段落は 0（PowerPoint と同じ）。 */
export function gapAbovePt(paragraphs: readonly Paragraph[], i: number, levels: readonly LevelSpacing[] | undefined, fontPt: number): number {
  if (i === 0) return 0;
  return gapPt(levels?.[levelOf(paragraphs[i - 1])]?.after, fontPt) + gapPt(levels?.[levelOf(paragraphs[i])]?.before, fontPt) * spreadAt(paragraphs, i, levels);
}

/** 広げたあきを段落に書く `<a:spcBef>`（gapAbovePt と同じ値）。広げない段落は空（レイアウトから受け継ぐ）。割合で書くので、
 *  後から文字の大きさを変えても比が保たれる。 */
export function spreadXml(paragraphs: readonly Paragraph[], i: number, levels: readonly LevelSpacing[] | undefined): string {
  const k = spreadAt(paragraphs, i, levels);
  const before = levels?.[levelOf(paragraphs[i])]?.before;
  if (k === 1 || !before) return "";
  const val = "pt" in before ? `<a:spcPts val="${Math.round(before.pt * k * 100)}"/>` : `<a:spcPct val="${Math.round(before.lines * k * 100000)}"/>`;
  return `<a:spcBef>${val}</a:spcBef>`;
}
