/**
 * phrase-break.ts — 日本語の題名と短い本文を、語の途中で折らない（純粋ロジック R2）。
 *
 * PowerPoint は日本語をどの文字の後でも折るので、狭い枠では「システ／ム」「入れ／る」のように切れる。しかも行の幅は開く
 * ソフトと書体で少し違い、見積もりで 1 行に入る文でも 1 文字だけ次の行に落ちる。そこで、折る場所を文節の切れ目から
 * 選び、行に余裕を残して、改行（`<a:br/>`・Shift+Enter と同じ）として書く。Markdown は変えない。
 *
 *  - 切れ目: 辞書つきの分割（Intl.Segmenter）を、助詞・送り仮名・1 文字の接辞・数と単位・括弧でつなぎ直したもの。
 *  - 行の数は増やさない。文節で折ると行が増える文は、そのままにする（題名は、入る大きさまで少し縮めてから試す）。
 *  - 書き出しとプレビューは同じ関数の結果（"\n" を含む段落）を描く（R8）。
 */
import type { InlineSegment, Paragraph } from "./slide-schema";
import { estTextWidth } from "./draw-target";
import { joinUnbreakable } from "./line-break-rules";

const HIRAGANA = /^[ぁ-ゖー]+$/;
const KANJI_1 = /^[一-鿿々]$/;
const KANJI_END = /[一-鿿々ァ-ヺー]$/;
const KANJI_START = /^[一-鿿々]/;
const JAPANESE = /[ぁ-ヺ一-鿿々]/;
const NUMBER_END = /[0-9０-９.,%％]$/;
/** 数の前に付く 1 文字（第3・約20）。 */
const NUMBER_PREFIX = /[第約計全各]$/;
/** 後ろで折ってよい助詞（後に長いひらがなの語が続くとき）。「では」「には」の途中では折らない。 */
const PARTICLE = /^[がをにはのでとへ]$/;
const PARTICLE_START = /^[はもがのをに]/;
/** 「止まって／いる」のような補助の動詞。前の「て」との間は文節の切れ目なので、ほかで折れないときに使う。 */
const AUXILIARY = /^(いる|いた|いな|いま|ある|おく|おい|しま|くだ|くれ|もら|みる|みた)/;
/** 文の切れ目の読点・句点・コロンなどの後では折ってよい。 */
const PAUSE_END = /[、。，．！？!?：:・／/]$/;

let segmenter: Intl.Segmenter | null | undefined;
function words(text: string): string[] {
  if (segmenter === undefined) segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("ja", { granularity: "word" }) : null;
  if (segmenter) return [...segmenter.segment(text)].map((s) => s.segment);
  return text.match(/[ァ-ヺー]+|[一-鿿々]+|[ぁ-ゖ]+|[A-Za-z0-9.,%-]+|\s+|[\s\S]/g) ?? [];
}

/** 「前の」「その」のような短い修飾。後ろの 1 文字の漢字（年・日・人）と離すと、「年より」だけが次の行に残る。 */
const SHORT_NO = /^[^\s]の$/;

/** 動詞に付く「方」（数え方・使い方・進め方）の前の部分。区切る辞書に無い語は「数え／方」と分かれて届く。 */
const VERB_STEM = /[一-鿿々ぁ-ゖ][いえきぎけげしじせちてでねびべみめりれ]$/;

/** 漢字とかなにまたがる 2 つの動詞をつないだ語（立ち上げる）。辞書に無いと「立ち／上げる」と分かれて届く。形容詞（新しい）は除く。 */
const FIRST_VERB = /^[一-鿿々]+[ぁ-ゖ]?[えきぎけげしじせちてでねびべみめりれ]$/;
const SECOND_VERB = /^[上込直合付替換出始終続入切取抜越分継戻下掛回返外離当止過][ぁ-ゖ]/;

/** 途中で折らないひとまとまり。つなぐと元の文字列に戻る。空白は前のまとまりの末尾に付く。 */
export function phrases(text: string): string[] {
  const out: string[] = [];
  let hiraganaRun = ""; // 直前のまとまりの末尾に続いているひらがな
  let lastWord = "";
  const ws = words(text);
  ws.forEach((w, i) => {
    const prev = out[out.length - 1];
    let join = prev !== undefined;
    if (join) {
      if (/^\s+$/.test(w)) join = true;
      else if (/\s$/.test(prev)) join = /[0-9０-９]\s$/.test(prev) && JAPANESE.test(w[0]) || HIRAGANA.test(w) || /^[0-9０-９]/.test(w) && prev.trim().length <= 1; // 「384 時間」「月 32 時間」
      else if (PAUSE_END.test(prev)) join = false;
      else if (HIRAGANA.test(w)) {
        let rest = w;
        for (let k = i + 1; k < ws.length && HIRAGANA.test(ws[k]); k++) rest += ws[k];
        join = !(prev.endsWith("て") && AUXILIARY.test(rest)) && !(PARTICLE.test(lastWord) && hiraganaRun === lastWord && !PARTICLE_START.test(rest) && [...rest].length >= 3);
      } else if (NUMBER_END.test(prev) || (NUMBER_PREFIX.test(prev) && /^[0-9０-９]/.test(w))) join = true; // 数と単位・第3
      else if (/[ァ-ヺー]$/.test(prev) && /^[ァ-ヺー]/.test(w)) join = true; // スマートフォン
      else if (KANJI_1.test(w)) { // 1 文字の漢字: 前が漢字・カタカナなら接尾（属人化・効率化）、でなければ次の語の頭
        join = KANJI_END.test(prev) && !HIRAGANA.test([...prev].pop()!) || /[0-9０-９] ?[かヶカケ]$/.test(prev) || SHORT_NO.test(prev) || (w === "方" && VERB_STEM.test(prev)); // 5か所・前の年・数え方
      } else if (FIRST_VERB.test(lastWord) && SECOND_VERB.test(w)) join = true;
      else if (KANJI_1.test(prev) && KANJI_START.test(w)) join = true; // 1 文字の接頭（新制度）
      else join = !JAPANESE.test(w) && !/^[0-9０-９A-Za-z]/.test(w) && !/^[（「『【〔［(]/.test(w);
    }
    hiraganaRun = HIRAGANA.test(w) ? (join ? hiraganaRun : "") + w : "";
    if (join) out[out.length - 1] += w;
    else out.push(w);
    lastWord = w;
  });
  return joinUnbreakable(out);
}

/** 行の幅に残す余裕。英数字の幅は開くソフトと書体で数 % 違う。全角だけの行はどの書体でも文字数 × 大きさだが、枠いっぱい
 *  （余りが 1% ほど）だと、最後の 1 文字が落ちるソフトがある（LibreOffice で確認）。 */
export const SLACK = 0.96;
const SLACK_FULL_WIDTH = 0.985;
const HAS_HALF_WIDTH = /[ -~]/;
/** 日本語と英数字の境目にすき間（全角の 1/4）を足して描くソフトがある（LibreOffice で確認）。数字の多い題名は、余裕の分では
 *  足りずに「見込／む」と最後の 1 文字が落ちるので、題名はすき間を足しても入る幅で折る。 */
const SCRIPT_BORDER = /(?<=[ぁ-ヺー一-鿿々])(?=[0-9A-Za-z])|(?<=[0-9A-Za-z%])(?=[ぁ-ヺー一-鿿々])/g;
const spacedWidth = (line: string, pt: number) => estTextWidth(line, pt) + (line.match(SCRIPT_BORDER)?.length ?? 0) * 0.25 * pt;

/** 熟語の間（「会計／システム」）で折る損。助詞の後で折れるなら、そちらを選ぶ。 */
const COMPOUND_COST = 0.15;
/** 補助の動詞の前（「止まって／いる」）で折る損。短い行ができても、ほかで折れるならそちらを選ぶ。 */
const AUXILIARY_COST = 0.5;
/** 「入荷の／集中」のように、修飾と名詞の間で折る損。ほぼ同じ長さで折れる「・」や読点の後があれば、そちらを選ぶ。 */
const MODIFIER_COST = 0.05;
/** 「近い／棚」「大きな／倉庫」のように、形容詞と名詞の間で折る損。続けて読む言葉なので、少し短い行ができても、読点や助詞の後を選ぶ。
 *  後ろの熟語の途中（「強い自然／言語検索」）は両方を切るので、もっと損にする。 */
const ADJECTIVE_COST = 0.1;
const ADJECTIVE_END = /[一-鿿々][しきさ]?[いな]$/;
const ADJECTIVE_NOUN_END = /[一-鿿々][しきさ]?[いな][一-鿿々ァ-ヺー]+$/;
const NOUN_START = /^[一-鿿々ァ-ヺ]/;
const breakCost = (line: string, next: string) => {
  if (line.endsWith("て") && AUXILIARY.test(next)) return AUXILIARY_COST;
  if (/[^も]の$/.test(line)) return MODIFIER_COST;
  if (ADJECTIVE_END.test(line) && NOUN_START.test(next)) return ADJECTIVE_COST;
  if (ADJECTIVE_NOUN_END.test(line)) return COMPOUND_COST + ADJECTIVE_COST;
  return HIRAGANA.test([...line].pop()!) || PAUSE_END.test(line) ? 0 : COMPOUND_COST;
};
/** 最後の行がこの文字数以下だと、間違いに見える。 */
const SHORT_LAST = 2;

/**
 * `text` を文節の切れ目だけで分けた行。`lines` 行までの、いちばん少ない行数を選ぶ。収まらなければ undefined。
 * `from` を渡すと、その行数より少なくはしない。
 * `even`: 行の長さをそろえる（題名）。でなければ前の行から詰める（本文）。
 */
export function phraseLines(text: string, maxW: number, pt: number, lines: number, even: boolean, from = 1): string[] | undefined {
  const units = phrases(text);
  const n = units.length;
  const joined = (from: number, to: number) => units.slice(from, to).join("");
  type Found = { cost: number; cut: number[] };
  const best = (from: number, left: number): Found | undefined => {
    if (from === n) return left === 0 ? { cost: 0, cut: [] } : undefined;
    if (left === 0) return undefined;
    let found: Found | undefined;
    for (let to = from + 1; to <= n; to++) {
      const line = joined(from, to).trimEnd();
      const w = estTextWidth(line, pt);
      if (w > maxW * (HAS_HALF_WIDTH.test(line) ? SLACK : SLACK_FULL_WIDTH) || (even && spacedWidth(line, pt) > maxW * SLACK_FULL_WIDTH)) break;
      const rest = best(to, left - 1);
      if (!rest) continue;
      const slack = to === n && !even ? 0 : (1 - w / maxW) ** 2;
      const bad = to === n ? (from > 0 && [...line].length <= SHORT_LAST ? 1 : 0) : breakCost(line, units[to]);
      const cost = slack + bad + rest.cost;
      if (!found || cost < found.cost) found = { cost, cut: [to, ...rest.cut] };
    }
    return found;
  };
  for (let k = from; k <= lines; k++) {
    const cut = best(0, k)?.cut;
    if (cut) return cut.map((to, i) => joined(i ? cut[i - 1] : 0, to));
  }
  return undefined;
}

/** 「止まって／いる」で折れている行があるか。 */
export const splitsAuxiliary = (lines: readonly string[]): boolean => lines.slice(1).some((l, i) => lines[i].endsWith("て") && AUXILIARY.test(l));

/** `wrapped`（折り返した行）が、語の途中で切れるか、1〜2 文字だけの行で終わるか。 */
export function breaksBadly(text: string, wrapped: readonly string[]): boolean {
  if (wrapped.length < 2) return false;
  if ([...wrapped[wrapped.length - 1].trim()].length <= SHORT_LAST) return true;
  const bare = (s: string) => s.replace(/\s+/g, "").length;
  const good = new Set<number>();
  phrases(text).reduce((sum, u) => { good.add(sum + bare(u)); return sum + bare(u); }, 0);
  let at = 0;
  return wrapped.slice(0, -1).some((l) => { at += bare(l); return !good.has(at); });
}

/** 行の頭（先頭の行を除く）の前に "\n" を入れた段落。太字やリンクの境目は保つ。 */
export function withLineBreaks(p: Paragraph, lines: readonly string[]): Paragraph {
  const at = new Set<number>();
  lines.slice(0, -1).reduce((sum, l) => { at.add(sum + l.length); return sum + l.length; }, 0);
  let pos = 0;
  const segments = p.segments.map((s): InlineSegment => {
    let text = "";
    for (const ch of s.text.split("")) {
      if (at.has(pos)) text = text.replace(/ +$/, "") + "\n";
      text += ch;
      pos++;
    }
    return { ...s, text };
  });
  return { ...p, segments };
}
