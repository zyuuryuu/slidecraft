/**
 * table-columns.ts — 文の多い表の列幅を、折り返した後の表の高さが最も低くなるように決める。純粋（R2）。
 *
 * 列幅を「いちばん長いセル」の比で配ると、長い文の列どうしが幅を取り合い、短い語の列（担当・期限）が 1 文字ずつ折れる。
 * 知られた方法を 2 つ重ねる:
 *  1. 自動の表レイアウト（W3C HTML 3 tables の sizing / CSS の auto table layout）: 列ごとに、折ってよい所で折った最小幅と、
 *     1 行に収まる最大幅を出し、余りを（最大 − 最小）の比で配る。
 *  2. 高さ最小の表（Gange・Marriott・Moulder・Stuckey, "Optimal automatic table layout", 2011 の問題設定）: 1 の答えから、
 *     列の間で幅を少しずつ移し、表が低くなる限り続ける。最適とは限らないが、1 より高くなることは無い。
 *
 * 幅の単位は em（全角 1 文字 ＝ 1）。セルの文字の測り方は table-layout が渡す（R8）。
 */

/** 1 つのセル。`em` ＝ 1 行に書いたときの幅、`word` ＝ 途中で折らないひと続きの幅。 */
export interface MeasuredCell { row: number; col: number; colSpan: number; rowSpan: number; em: number; word: number; /** 改行のあるセルの、行ごとの幅（無ければ 1 行＝`em`）。 */ lines?: readonly number[] }

/** 列の間で動かす幅（em）。大きく動かしてから細かく詰める。 */
const MOVES = [4, 2, 1, 0.5];
const MAX_ROUNDS = 60;
/** 1 行に収まる列に見込む余裕。見積もりより字が広い書体でも折れないようにする。 */
const SLACK = 1.06;

const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

/** `width` em に入れたときの行数。 */
export const linesIn = (em: number, width: number) => Math.max(1, Math.ceil(em / Math.max(0.5, Math.floor(width * 2 + 1e-6) / 2)));

/** セルが `width` em に入れたときに取る行数（改行した行ごとに数える）。 */
export const cellLines = (c: Pick<MeasuredCell, "em" | "lines">, width: number) => sum((c.lines ?? [c.em]).map((em) => linesIn(em, width)));

/** 折り返した表の悪さ。まず行の高さの合計、次に全セルの行数（同じ高さなら、折れるセルが少ないほう）。 */
function cost(cells: readonly MeasuredCell[], widths: readonly number[], padEm: number, nrow: number): number {
  const rows = new Array<number>(nrow).fill(1);
  let all = 0;
  for (const c of cells) {
    const lines = cellLines(c, sum(widths.slice(c.col, c.col + c.colSpan)) + (c.colSpan - 1) * padEm);
    all += lines;
    for (let r = c.row; r < c.row + c.rowSpan && r < nrow; r++) rows[r] = Math.max(rows[r], lines / c.rowSpan);
  }
  return sum(rows) + all / 1000;
}

/**
 * 列の文字の幅（em・左右の余白を除く）。`total` ＝ 全部の列の文字の幅の合計、`padEm` ＝ 1 列の左右の余白。
 * 最小幅でも入らないとき（列が多すぎる）は undefined。
 */
export function lowestColumns(cells: readonly MeasuredCell[], ncol: number, total: number, padEm: number): number[] | undefined {
  const min = new Array<number>(ncol).fill(1), max = new Array<number>(ncol).fill(1);
  for (const c of cells) if (c.colSpan === 1) {
    min[c.col] = Math.max(min[c.col], c.word * SLACK + 0.4);
    max[c.col] = Math.max(max[c.col], c.em * SLACK);
  }
  for (let i = 0; i < ncol; i++) max[i] = Math.max(max[i], min[i]); // 折らない列は最小幅のほうが広い。逆転したまま配ると幅が負になる
  const room = total - sum(min);
  if (room < 0) return undefined;
  const stretch = sum(max) - sum(min);
  const widths = min.map((m, i) => m + (stretch > 0 ? (max[i] - m) * (room / stretch) : room / ncol));
  const nrow = Math.max(0, ...cells.map((c) => c.row + c.rowSpan));
  let best = cost(cells, widths, padEm, nrow);
  for (const move of MOVES) for (let round = 0; round < MAX_ROUNDS; round++) {
    let pick: { from: number; to: number; cost: number } | undefined;
    for (let from = 0; from < ncol; from++) {
      if (widths[from] - move < min[from] - 1e-9) continue;
      for (let to = 0; to < ncol; to++) {
        if (to === from) continue;
        widths[from] -= move; widths[to] += move;
        const next = cost(cells, widths, padEm, nrow);
        widths[from] += move; widths[to] -= move;
        if (next < (pick?.cost ?? best) - 1e-9) pick = { from, to, cost: next };
      }
    }
    if (!pick) break;
    widths[pick.from] -= move; widths[pick.to] += move;
    best = pick.cost;
  }
  return widths;
}
