/**
 * number-heading.ts — #1276: KPI の項目を「見出しに数字、その下に説明」の順で書いたとき（`### 384 時間` / `- 年間の合計`）。
 * 決まりは「見出しが名前、1 行目が数字」なので、説明の文が大きな数字の枠に入り、題名に重なっていた。純粋（R2）。
 *
 * 見出しの数字を、名前の無い項目の数字として読む。描くとき（drawnSlide）とフォームだけの扱いで、原稿は書いたまま残る。
 * 決まりどおりの原稿を読み替えないよう、次のどれかに当たれば何もしない:
 *  - 見出しが数字と単位だけではない（「2026 年度」「1 位」「30 代」「3 年目」は名前）。
 *  - 下の行が数字か、書き手が太字で立てた値（`**過去最高**`）、または空行が 2 つ（「数字なし」の印、#1184）。
 *  - 同じページに、見出しも 1 行目も数字の項目がある（「10 GB / 500 円」と並ぶ「1 GB / 無料」は、見出しが名前）。
 */
import type { Paragraph, SlideIR } from "./slide-schema";
import { kpiValueIndex, looksLikeNumber } from "./kpi-value-line";
import { isNumberish } from "./line-parts";
import { isBlankParagraphs } from "./placeholder-binding";

const textOf = (p: Paragraph) => p.segments.map((s) => s.text).join("").trim()
  .replace(/[０-９％．，＋－]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
/** 順番・年代・時期・規格の名前になる言い方（数字で始まるが、量ではない）。 */
const NAME = /(?:位|代|目|番|号|期|年度|版|級|章|歳|時|[^間]週|\d\s*[GDQ])$/;
/** 「10 部署の合計」「1 日に来る人」のように、数の後へ文が続く言い方（「3 人に 1 人」は値）。 */
const PHRASE = /^\D{0,3}\d[\d,.]*\s*[^\d\s]*(?:[のをがは]|に(?!\s*\d))/;
/** 「2 時間 15 分」の後ろの部分。 */
const SECOND_UNIT = /(\D)\d+\s*(?:分|秒|日|か月|カ月|ヶ月)$/;

/** 数字と単位だけの見出しか。`n` = 項目の番号（番号だけの見出し「1」「2」は順番）。 */
function isFigure(p: Paragraph, n: number): boolean {
  const text = textOf(p).replace(SECOND_UNIT, "$1").replace(/週間$/, "日"); // 「2 週間」は時期ではなく長さ
  return isNumberish(text) && !NAME.test(text) && !PHRASE.test(text) && text !== String(n);
}

/** 数字の枠に入る値として書かれた行か。 */
const isValue = (p: Paragraph) => looksLikeNumber(p) && !PHRASE.test(textOf(p));

/** 1 つの項目だけを見て、見出しが数字で、下が説明か。 */
export function hasNumberHeading(paragraphs: readonly Paragraph[], n: number): boolean {
  const [head, ...under] = paragraphs;
  if (!head?.heading || under.some((p) => p.heading) || !isFigure(head, n)) return false;
  const first = under.findIndex((p) => !isBlankParagraphs([p]));
  return (first === 0 || first === 1) && !isValue(under[first]);
}

/** 見出しも 1 行目も数字の項目か（見出しの数字は名前）。 */
function hasFigureName(paragraphs: readonly Paragraph[], n: number): boolean {
  const [head, ...under] = paragraphs;
  const value = under[kpiValueIndex(under)];
  return !!head?.heading && isFigure(head, n) && !!value && /\d/.test(textOf(value)) && isValue(value);
}

/** 見出しの数字を数字として読む項目の idx。 */
export function numberHeadings(slide: SlideIR): ReadonlySet<string> {
  const items = slide.groupKind === "kpi" ? slide.placeholders.filter((c) => /^[1-9]$/.test(c.idx)) : [];
  if (items.some((c) => hasFigureName(c.paragraphs, Number(c.idx)))) return new Set();
  return new Set(items.filter((c) => hasNumberHeading(c.paragraphs, Number(c.idx))).map((c) => c.idx));
}

/** 見出しの数字を、名前の無い項目の 1 行目（数字の行）にしたもの。 */
export const headingToNumber = ([head, ...under]: readonly Paragraph[]): Paragraph[] => [{ segments: head.segments }, ...under];

/** headingToNumber の逆。フォームで直した項目を、書いたときの順のまま残す。読み戻せない形になったら `paragraphs` のまま。 */
export function numberToHeading(paragraphs: Paragraph[], n: number): Paragraph[] {
  if (paragraphs.length === 0 || paragraphs[0].heading) return paragraphs;
  const written = [{ ...paragraphs[0], heading: true }, ...paragraphs.slice(1)];
  return hasNumberHeading(written, n) ? written : paragraphs;
}

/** 見出しの数字を数字の枠へ描くスライド。当てはまらなければ同じ object。 */
export function withNumberHeadings(slide: SlideIR): SlideIR {
  const idxs = numberHeadings(slide);
  return idxs.size === 0 ? slide : { ...slide, placeholders: slide.placeholders.map((c) => (idxs.has(c.idx) ? { ...c, paragraphs: headingToNumber(c.paragraphs) } : c)) };
}
