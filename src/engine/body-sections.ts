/**
 * body-sections.ts — 文の多いページの本文を、小見出しのまとまりごとに組む（段組）。純粋（R2）。
 *
 * 本文 1 枠に「### 現状 / ### 課題 / ### 提案」と長い箇条書きが続くと、1 行が 50 字を超えて読みにくく、入りきらない分は
 * 次のページに 1 行だけ送られていた。横書きの 1 行はおよそ 40 字まで、長ければ段組にする（W3C 日本語組版処理の要件）
 * という知られた決まりに従い、同じ面・同じ文字の大きさのまま組み替える。
 *
 *  - rows: 見出しを左、文を右に置いて罫線で区切る（文が長いとき）。 columns: まとまりを横に並べる（項目が短いとき）。
 *  - flow: 小見出しの無い長い箇条書きが 1 枠に入らないとき、項目の切れ目で 2 列に分ける。左右の高さが最もそろう所で切る。
 *  - どれでも入らないときは組まない（ページは勝手に割らず、診断 body-overflow が知らせる）。
 *
 * 描くときだけの扱い（group-draw.drawnSlide が呼ぶ）。原稿・フォームは 1 つの本文のまま。診断と、AI が自分で頼む分割（distill）も
 * onePage を読むので、組めば入るページには警告が出ない（R8）。
 */
import type { Paragraph, PlaceholderContent, SlideIR } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo, PlaceholderStyle } from "./template-loader";
import type { Box } from "./draw-target";
import { fieldSlotOf } from "./field-rows";
import { orderedBodies } from "./template-catalog";
import { slideFigures } from "./slide-figures";
import { isGroupedSlide, slideMarker } from "./slide-markers";
import { baseLineFactor } from "./list-indent";
import { continuedNumbers } from "./list-markers";
import { bodyTextFit, bodyTextHeightPt, type FitStyle } from "./text-fit";
import { stackArea } from "./stack-area";
import { bodyPlaceholders } from "./visual-placement";
import { extraBody } from "./body-split";
import { denseStyles, withDenseText } from "./dense-text";

type Style = FitStyle & Pick<PlaceholderStyle, "fontSize">;
interface Sections { look: "rows" | "columns" | "flow"; parts: Paragraph[][] }

const INSET_IN = 0.1; // text-fit の枠の内側の余白
/** 1 行の字数の上限（全角）。これより長い行が折り返す本文は、まとまりごとに組む。 */
const LONG_LINE_EM = 40;
const COL_GAP_IN = 0.4;
const ROW_GAP_IN = 0.26;
const MAX_ROW_GAP_IN = 0.56;
/** 見出しの列の幅（面の幅に対する割合の上限）。 */
const LABEL_SHARE = 0.24;
const LABEL_MIN_IN = 1.2;
const MAX_SECTIONS = 4;
/** 入りきるページを組み替えるのは、行がこれ以上あるときだけ。 */
const MANY_LINES = 8;
/** 列に入れて平均でこの行数までに収まる短い項目なら、横に並べる。 */
const SHORT_LINES = 2;
/** 見積もりより 1 行ほど折り返しが増えても入るように残す高さ（行）。 */
const SPARE_LINES = 0.6;

const textOf = (p: Paragraph) => p.segments.map((s) => s.text).join("").trim();
const emOf = (p: Paragraph) => [...textOf(p)].reduce((n, c) => n + (c.charCodeAt(0) < 0x80 ? 0.6 : 1), 0);
const filled = (list: readonly Paragraph[]) => list.filter((p) => textOf(p) !== "");
const isLabel = (list: readonly Paragraph[]) => list.length === 1 && !!list[0].heading;

const heightIn = (list: readonly Paragraph[], style: Style, w: number) => bodyTextHeightPt(list, { ...style, w }) / 72 + 2 * INSET_IN;
const lineIn = (style: Style) => (style.fontSize * 1.2 * baseLineFactor(style.levelSpacing)) / 72;

/** 小見出しごとのまとまり。見出しの前に文がある・中身の無い見出しがあるときは undefined。 */
function headed(paragraphs: readonly Paragraph[]): Paragraph[][] | undefined {
  const parts: Paragraph[][] = [];
  for (const p of filled(paragraphs)) {
    if (p.heading) parts.push([p]);
    else if (parts.length === 0) return undefined;
    else parts[parts.length - 1].push(p);
  }
  return parts.length >= 2 && parts.length <= MAX_SECTIONS && parts.every((s) => s.length >= 2) ? parts : undefined;
}

/** いちばん上の段の項目と、その下の段をひとまとまりにした並び。 */
function items(paragraphs: readonly Paragraph[]): Paragraph[][] {
  const out: Paragraph[][] = [];
  for (const p of filled(paragraphs)) {
    if (out.length > 0 && (p.level ?? 0) > 0) out[out.length - 1].push(p);
    else out.push([p]);
  }
  return out;
}

function labelWidth(labels: readonly Paragraph[], style: Style, w: number): number {
  const widest = Math.max(...labels.map(emOf));
  return Math.min(w * LABEL_SHARE, Math.max(LABEL_MIN_IN, ((widest + 0.8) * style.fontSize) / 72 + 2 * INSET_IN));
}

/** 見出しを左、文を右に置いた枠（1 つ目は見出し、2 つ目はその文、…の順）と、行の間の罫線。`lead` は上に全幅で置く文。 */
function rowBoxes(texts: readonly (readonly Paragraph[])[], style: Style, area: Box): { boxes: Box[]; rules: Box[] } | undefined {
  const lead = texts.length % 2 ? texts[0] : undefined;
  const cells = lead ? texts.slice(1) : texts;
  const labels = cells.filter((_, i) => i % 2 === 0), bodies = cells.filter((_, i) => i % 2 === 1);
  if (bodies.length === 0 || !labels.every(isLabel)) return undefined;
  const lw = labelWidth(labels.map((l) => l[0]), style, area.w);
  const tx = area.x + lw + COL_GAP_IN / 2, tw = area.w - lw - COL_GAP_IN / 2;
  const leadH = lead ? heightIn(lead, style, area.w) : 0;
  const heights = bodies.map((b, i) => Math.max(heightIn(b, style, tw), heightIn(labels[i], style, lw)));
  const need = leadH + heights.reduce((a, b) => a + b, 0) + ROW_GAP_IN * (bodies.length - (lead ? 0 : 1));
  const free = area.h - need - lineIn(style) * SPARE_LINES;
  if (free < 0) return undefined;
  const gap = Math.min(MAX_ROW_GAP_IN, ROW_GAP_IN + (free * 0.5) / bodies.length);
  const boxes: Box[] = [], rules: Box[] = [];
  let y = area.y;
  if (lead) { boxes.push({ ...area, h: leadH }); y += leadH + gap; }
  heights.forEach((h, i) => {
    if (i > 0 || lead) rules.push({ x: area.x, y: y - gap / 2, w: area.w, h: 0 });
    boxes.push({ x: area.x, y, w: lw, h }, { x: tx, y, w: tw, h });
    y += h + gap;
  });
  return { boxes, rules };
}

/** `count` 個の文を同じ幅で並べた枠。1 列が狭いか、入らないときは 2 段にする。`lead` は上に全幅。 */
function columnBoxes(texts: readonly (readonly Paragraph[])[], style: Style, area: Box): Box[] | undefined {
  const across = (n: number): Box[] | undefined => {
    const w = (area.w - COL_GAP_IN * (n - 1)) / n;
    const rows = Math.ceil(texts.length / n);
    const heights = Array.from({ length: rows }, (_, r) => Math.max(...texts.slice(r * n, r * n + n).map((t) => heightIn(t, style, w))));
    const free = area.h - heights.reduce((a, b) => a + b, 0) - ROW_GAP_IN * (rows - 1);
    if (free < 0) return undefined;
    const tops = heights.map((_, r) => area.y + heights.slice(0, r).reduce((a, b) => a + b + ROW_GAP_IN, 0));
    return texts.map((_, i) => {
      const r = Math.floor(i / n);
      return { x: area.x + (i % n) * (w + COL_GAP_IN), y: tops[r], w, h: rows === 1 ? area.h : heights[r] };
    });
  };
  const tries = texts.length <= 3 ? [texts.length] : texts.length === 4 ? [4, 2] : [3];
  for (const n of tries) { const b = across(n); if (b) return b; }
  return undefined;
}

/** 1 つ目の文を上に全幅で、残りをその下に並べた枠。 */
function ledColumns(texts: readonly (readonly Paragraph[])[], style: Style, area: Box): Box[] | undefined {
  const h = heightIn(texts[0], style, area.w);
  const below = columnBoxes(texts.slice(1), style, { ...area, y: area.y + h + ROW_GAP_IN / 2, h: area.h - h - ROW_GAP_IN / 2 });
  return below && [{ ...area, h }, ...below];
}

/** 2 列に分ける切れ目。左右の高い方が最も低くなる所。 */
function balancedHalves(paragraphs: readonly Paragraph[], style: Style): Paragraph[][] | undefined {
  const units = items(paragraphs);
  const w = (style.w - COL_GAP_IN) / 2;
  if (heightIn(paragraphs, style, w) > 2 * style.h + 2 * lineIn(style)) return undefined; // どう切っても入らない量は、切り所を探さない
  let best: { parts: Paragraph[][]; h: number } | undefined;
  for (let k = 1; k < units.length; k++) {
    if (units[k - 1].some((p) => p.heading)) continue; // 見出しだけを列の終わりに残さない
    const first = units.slice(0, k).flat();
    const parts = [first, continuedNumbers(first, units.slice(k).flat())]; // #1351: 右の列の番号は左の続き
    const h = Math.max(...parts.map((p) => heightIn(p, style, w)));
    if (!best || h < best.h) best = { parts, h };
  }
  return best && best.h + lineIn(style) * SPARE_LINES <= style.h ? best.parts : undefined;
}

/** 本文の組み方。1 枠のままでよいとき・どう組んでも入らないときは undefined。 */
export function bodySections(paragraphs: readonly Paragraph[], style: Style, lead: readonly Paragraph[] = []): Sections | undefined {
  if (!(style.w > 0 && style.h > 0 && style.fontSize > 0)) return undefined;
  const { lines, maxLines } = bodyTextFit([...lead, ...paragraphs], style);
  const over = lines > maxLines;
  const parts = headed(paragraphs);
  const area = { x: 0, y: 0, w: style.w, h: style.h };
  if (parts) {
    const em = ((style.w - 2 * INSET_IN) * 72) / style.fontSize;
    const body = parts.flatMap((s) => s.slice(1));
    const long = em > LONG_LINE_EM && lines >= MANY_LINES && body.some((p) => emOf(p) > LONG_LINE_EM);
    if (!over && !long) return undefined;
    const colW = (style.w - COL_GAP_IN * (parts.length - 1)) / parts.length;
    const oneLine = bodyTextHeightPt(body, { ...style, w: 1000 });
    const short = bodyTextHeightPt(body, { ...style, w: colW }) <= oneLine * SHORT_LINES;
    const rows: Sections = { look: "rows", parts: parts.flatMap((s) => [[s[0]], s.slice(1)]) };
    const columns: Sections = { look: "columns", parts };
    const fits = (s: Sections) => (s.look === "rows" ? !!rowBoxes(withLead(lead, s.parts), style, area) : lead.length === 0 && !!columnBoxes(s.parts, style, area));
    return (short ? [columns, rows] : [rows, columns]).find(fits);
  }
  const halves = over && lead.length === 0 ? balancedHalves(paragraphs, style) : undefined;
  return halves && { look: "flow", parts: halves };
}
const withLead = (lead: readonly Paragraph[], parts: readonly (readonly Paragraph[])[]) => (lead.length ? [lead, ...parts] : parts);

/** 本文を 1 枚に入れる体裁と組み方。もとの大きさで入る・組めば入るときはそれを、入らないときは 1 段ずつ下げた大きさ
 *  （dense-text）で試す。どれでも入らないときは undefined（診断 body-overflow が知らせる。ページは勝手に割らない）。 */
export function onePage<S extends Style>(paragraphs: readonly Paragraph[], style: S, lead: readonly Paragraph[] = []): { style: S; sections?: Sections } | undefined {
  for (const s of [style, ...denseStyles(style)]) {
    const sections = bodySections(paragraphs, s, lead);
    if (sections) return { style: s, sections };
    const { lines, maxLines } = bodyTextFit([...lead, ...paragraphs], s);
    if (lines <= maxLines) return { style: s };
  }
  return undefined;
}

/** 列に分けて書いた文だけのページの、列の文（番号順）。 */
function columnTexts(slide: SlideIR): PlaceholderContent[] | undefined {
  if (isGroupedSlide(slide) || slideMarker(slide) || slideFigures(slide).length > 0 || slide.placeholders.some((p) => p.idx === "0")) return undefined;
  const texts = slide.placeholders.filter((p) => /^[1-9]$/.test(p.idx)).sort((a, b) => Number(a.idx) - Number(b.idx));
  return texts.length >= 2 && texts.every((t) => filled(t.paragraphs).length > 0) ? texts : undefined;
}

/** 列の上に全幅で置く結論の行か（sectionedSlide が先頭に足したもの）。 */
const isLead = (texts: readonly (readonly Paragraph[])[]) => texts.length >= 3 && texts[0].every((p) => !p.bullet && !p.heading && p.segments.every((s) => s.bold)) && texts.slice(1).every((t) => !!t[0].heading || !!t[0].bullet);

/** 組み替えの対象になる本文。文だけのページの、ただ 1 つの本文。 */
function soleText(slide: SlideIR): PlaceholderContent | undefined {
  if (slide.arrange || slide.sectionBreak || slide.derived || isGroupedSlide(slide) || slideMarker(slide) || slideFigures(slide).length > 0) return undefined;
  if (slide.placeholders.some((p) => p.idx === "0")) return undefined;
  const texts = slide.placeholders.filter((p) => /^[1-9]$/.test(p.idx));
  return texts.length === 1 && texts[0].idx === "1" ? texts[0] : undefined;
}

/** 本文をまとまりごとの文に分けたスライド（描くとき用）。組まないときは同じ object。 */
export function sectionedSlide(slide: SlideIR, layout: Pick<LayoutInfo, "placeholders" | "sectionsOf" | "arranged"> & Partial<Pick<LayoutInfo, "decorations" | "images" | "staticTexts">>): SlideIR {
  const plain = bodyPlaceholders(layout.placeholders);
  // `sectionsOf`: このスライド用に組んだ後の layout。組む前の本文の枠で、同じ答えを出す。
  const { style, bodies } = layout.sectionsOf ?? { style: stackArea(plain, layout)?.style, bodies: plain.length };
  if (!style) return slide;
  // 結論の行（Takeaway:）の枠が無いテンプレートでは、本文の先頭に入る。組んだときは上に全幅で置く。
  const callout = layout.placeholders.some((p) => fieldSlotOf(p) === "callout") ? undefined : slide.placeholders.find((p) => p.idx === "callout");
  const lead = filled(callout?.paragraphs ?? []).map((p) => ({ segments: p.segments.map((s) => ({ ...s, bold: true })) }));
  const columns = columnTexts(slide);
  if (columns && callout && lead.length > 0 && columns.length > bodies) {
    return { ...slide, placeholders: [...slide.placeholders.filter((p) => p !== callout && !columns.includes(p)), ...[lead, ...columns.map((c) => c.paragraphs)].map((paragraphs, i) => ({ idx: String(i + 1), paragraphs }))] };
  }
  const text = soleText(slide);
  // 描き方を決めた後の layout（文字を小さくした枠など）では、決め直さない。答えが変わると、分けた後半の文に枠が無く、消える。
  if (!text || bodies !== 1 || (layout.arranged && !layout.sectionsOf)) return slide;
  const s = onePage(text.paragraphs, style, lead)?.sections;
  if (!s) return slide;
  const parts = withLead(lead, s.parts).map((paragraphs, i) => ({ idx: String(i + 1), paragraphs: [...paragraphs] }));
  return { ...slide, placeholders: [...slide.placeholders.filter((p) => p !== text && (lead.length === 0 || p !== callout)), ...parts] };
}

/** 結論の行の枠のうち、その行が無いので列の文が入るもの（これまでどおりに入れる）。図と表は入れない（#1333）。 */
function openLines(slide: SlideIR, layout: Pick<LayoutInfo, "placeholders">): number {
  if (slide.placeholders.some((p) => p.idx === "callout")) return 0;
  const { all, visual } = orderedBodies(layout.placeholders);
  return all.filter((p) => !visual.includes(p) && fieldSlotOf(p) === "callout").length;
}

/**
 * 本文の枠が文の数より少ないページ（上で分けた本文と、列の足りないテンプレートの `<!-- col -->`）に、文の数だけ枠を作った
 * layout。足りているとき・入らないときは同じ object。
 */
export function sectionsLayout<L extends Pick<LayoutInfo, "placeholders" | "sectionsOf" | "rules">>(slide: SlideIR, layout: L & Partial<Pick<LayoutInfo, "decorations" | "images" | "staticTexts">>): L {
  const texts = columnTexts(slide)?.map((p) => filled(p.paragraphs));
  const bodies = bodyPlaceholders(layout.placeholders);
  if (!texts || bodies.length === 0 || bodies.length > 2 || texts.length <= bodies.length + openLines(slide, layout)) return layout;
  const area = stackArea(bodies, layout);
  if (!area) return layout;
  const styles = [area.style, ...denseStyles(area.style)];
  const placedIn = (style: PlaceholderStyle) => { const rows = rowBoxes(texts, style, area.box); return { style, rows, boxes: rows?.boxes ?? (isLead(texts) ? ledColumns(texts, style, area.box) : columnBoxes(texts, style, area.box)) }; };
  const found = styles.map(placedIn).find((p) => p.boxes);
  if (!found?.boxes) return layout;
  const { rows, boxes, style } = found;
  const sized = (p: PlaceholderInfo) => (style === area.style ? p : withDenseText(p, style));
  const taken = new Set(layout.placeholders.map((p) => p.idx));
  const last = bodies[bodies.length - 1];
  const added: PlaceholderInfo[] = boxes.slice(bodies.length).map((box) => sized(extraBody(last, box, taken)));
  const placed = layout.placeholders.map((p) => { const i = bodies.indexOf(p); return i < 0 ? p : sized(extraBody(p, boxes[i])); });
  return { ...layout, placeholders: [...placed, ...added], sectionsOf: { style: area.style, bodies: bodies.length }, ...(rows ? { rules: rows.rules.map((r) => ({ ...r, color: area.style.fontColor })) } : {}) };
}

/** 罫線の濃さ（文字の色の何 % か）。書き出しとプレビューが読む。 */
export const RULE_ALPHA = 30;

/** フォームの欄を作るための layout。段組は描くときだけの扱いなので、原稿に無い枠の欄は出さない。 */
export function writtenLayout<L extends Pick<LayoutInfo, "placeholders" | "sectionsOf">>(slide: SlideIR, layout: L): L {
  if (!layout.sectionsOf) return layout;
  const texts = slide.placeholders.filter((p) => /^[1-9]$/.test(p.idx)).length;
  const extra = new Set(bodyPlaceholders(layout.placeholders).slice(Math.max(texts, layout.sectionsOf.bodies)));
  return extra.size > 0 ? { ...layout, placeholders: layout.placeholders.filter((p) => !extra.has(p)) } : layout;
}
