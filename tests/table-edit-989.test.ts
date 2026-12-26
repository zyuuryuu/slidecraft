/**
 * table-edit-989.test.ts — #989 方針 2: フォームの表の編集（engine/table-edit）と、赤丸・赤枠の追随（engine/table-marks）。
 *  - 行・列の足し引きで、結合セルは同じセルのまま、赤丸・赤枠は同じセルを指したまま。
 *  - 直した所以外の Markdown は変わらず、書いた表はそのまま読み戻せる（書き出し → 読み取りで同じ表と印になる）。
 *  - 本文の横（列）に置いた表・図の赤丸・赤枠も、書き出した Markdown から読み戻せる。
 */
import { describe, it, expect } from "vitest";
import {
  setTableCell, insertTableRow, insertTableColumn, deleteTableRows, deleteTableColumns, splitTableCell, type TableEdit,
} from "../src/engine/table-edit";
import { markCellRange } from "../src/engine/table-marks";
import { tableGrid } from "../src/engine/table-merge";
import { withLabel, setFigureMarks, markableNodes, dragMark, NEW_MARK_BOX } from "../src/engine/figure-mark-edit";
import { parseMd, parseMdReport } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { slideFigures } from "../src/engine/slide-figures";
import type { TableBlock } from "../src/engine/slide-schema";

const table = (md: string): TableBlock => parseMd(`# T\n\n${md}`).slides[0].table!;
const mdOf = (t: TableBlock): string => serializeMd({ slides: [{ layout: "auto", placeholders: [], table: t }] }).trim();
function ok(e: TableEdit): TableBlock {
  if ("refused" in e) throw new Error(e.refused);
  return e.table;
}
/** 書き出して読み戻しても同じ表・同じ印。 */
function roundTrips(t: TableBlock) {
  const back = parseMd(mdOf(t)).slides[0].table;
  expect(back?.rows).toEqual(t.rows);
  expect(back?.marks).toEqual(t.marks);
}

const PLAIN = `| 形式 | 場面 | 受け手 |
| --- | --- | --- |
| PowerPoint | 直す | 編集 |
| PDF | 送る | 読む |
| PNG | 貼る | 見る |
<!-- mark: rect cell=3,1:4,3 -->
<!-- mark: circle cell="直す" "ここ" -->`;

describe("セルの文字", () => {
  it("直したセルの行だけが変わる", () => {
    const before = mdOf(table(PLAIN)).split("\n");
    const after = mdOf(ok(setTableCell(table(PLAIN), 2, 1, "メールで送る"))).split("\n");
    expect(after.filter((l, i) => l !== before[i])).toEqual(["| PDF | メールで送る | 読む |"]);
    expect(after).toHaveLength(before.length);
  });
  it("文字で指した印のセルを書き換えると、位置で指し直す", () => {
    const t = ok(setTableCell(table(PLAIN), 1, 1, "書きかえる"));
    expect(t.marks![1]).toEqual({ shape: "circle", cell: { row: 2, col: 2 }, label: "ここ" });
    expect(t.marks![0]).toEqual({ shape: "rect", cell: { row: 3, col: 1, row2: 4, col2: 3 } });
  });
  it("ほかのセルに同じ文字を入れても、印は元のセルのまま", () => {
    const t = ok(setTableCell(table(PLAIN), 0, 0, "直す"));
    expect(markCellRange(t, t.marks![1])).toEqual({ r1: 1, c1: 1, r2: 1, c2: 1 });
  });
  it("`|`・改行・結合の記号も、読み戻して同じ文字になる", () => {
    for (const text of ["a|b", "a\\|b", "C:\\", "1 行目\n2 行目", "<<", "^^", "  前後  ", "**太字**"]) {
      const t = ok(setTableCell(table(PLAIN), 1, 0, text));
      roundTrips(t);
      expect(tableGrid(t.rows, true).merged, text).toBe(false);
    }
  });
  it("行の全部が「-」になる書き換えは断る（区切りの行と区別できない）", () => {
    expect(setTableCell(table("| a |\n|---|\n| 1 |"), 1, 0, "-")).toEqual({ refused: "dashes" });
  });
});

describe("行と列", () => {
  it("足した行・列の分だけ、位置で指した印がずれる", () => {
    const t = ok(insertTableColumn(ok(insertTableRow(table(PLAIN), 1)), 0));
    expect(t.rows[1]).toEqual(["", "", "", ""]);
    expect(t.marks![0].cell).toEqual({ row: 4, col: 2, row2: 5, col2: 4 });
    expect(t.marks![1].text).toBe("直す");
    roundTrips(t);
  });
  it("範囲の途中に足すと範囲が広がり、減らすと縮み、全部消えると印も消える", () => {
    expect(ok(insertTableRow(table(PLAIN), 3)).marks![0].cell).toEqual({ row: 3, col: 1, row2: 5, col2: 3 });
    expect(ok(deleteTableRows(table(PLAIN), 2, 2)).marks![0].cell).toEqual({ row: 3, col: 1, row2: 3, col2: 3 });
    expect(ok(deleteTableRows(table(PLAIN), 2, 3)).marks!.map((m) => m.text)).toEqual(["直す"]);
    expect("marks" in ok(deleteTableRows(table("| a |\n|---|\n| 1 |\n| 2 |\n<!-- mark: rect cell=2,1 -->"), 1, 1))).toBe(false);
  });
  it("何も指していない印と % の印は触らない", () => {
    const md = "| a | b |\n|---|---|\n| 1 | 2 |\n<!-- mark: rect cell=\"無い\" -->\n<!-- mark: rect 1% 2% 3% 4% -->";
    const t = table(md);
    expect(ok(insertTableRow(t, 1)).marks).toEqual(t.marks);
  });
  it("見出しの行・最後の行・最後の列は消せない。全部「-」の行が残る消し方も断る", () => {
    const t = table("| a | b |\n|---|---|\n| - | 2 |\n| 3 | 4 |");
    expect(insertTableRow(t, 0)).toEqual({ refused: "header" });
    expect(deleteTableRows(t, 0, 0)).toEqual({ refused: "header" });
    expect(deleteTableRows(t, 1, 2)).toEqual({ refused: "last" });
    expect(deleteTableColumns(t, 0, 1)).toEqual({ refused: "last" });
    expect(deleteTableColumns(t, 1, 1)).toEqual({ refused: "dashes" });
  });
});

describe("結合セル", () => {
  const MERGED = "| 区分 | 上期 | << |\n|---|---|---|\n| 東 | 1 | 2 |\n| ^^ | 3 | 4 |\n<!-- mark: rect cell=2,1 -->";
  it("結合の途中に足すと結合が広がる。先頭の行・列を消しても文字は残る", () => {
    expect(ok(insertTableRow(table(MERGED), 2)).rows).toEqual([["区分", "上期", "<<"], ["東", "1", "2"], ["^^", "", ""], ["^^", "3", "4"]]);
    expect(ok(insertTableColumn(table(MERGED), 2)).rows[0]).toEqual(["区分", "上期", "<<", "<<"]);
    const t = ok(deleteTableRows(table(MERGED), 1, 1));
    expect(t.rows).toEqual([["区分", "上期", "<<"], ["東", "3", "4"]]);
    expect(t.marks).toEqual([{ shape: "rect", cell: { row: 2, col: 1 } }]);
    expect(ok(deleteTableColumns(table(MERGED), 1, 1)).rows[0]).toEqual(["区分", "上期"]);
  });
  it("解除すると文字は左上に残り、ほかは空になる", () => {
    const t = ok(splitTableCell(table(MERGED), 1, 0));
    expect(t.rows).toEqual([["区分", "上期", "<<"], ["東", "1", "2"], ["", "3", "4"]]);
    roundTrips(t);
  });

  // 乱数の表（結合つき）で、足し引きの後も「どの文字のセルが、どこからどこまでか」が期待どおりか。
  it("どんな結合でも、行・列の足し引きで形と印が保たれる（乱数 400 表）", () => {
    let seed = 7;
    const rnd = (n: number) => Math.floor(((seed = (seed * 48271) % 2147483647) / 2147483647) * n);
    type Area = { r1: number; c1: number; r2: number; c2: number };
    const areas = (t: TableBlock) => new Map(tableGrid(t.rows, true).at.flat().filter((c) => c.text).map((c) => [c.text, { r1: c.r, c1: c.c, r2: c.r + c.rowSpan - 1, c2: c.c + c.colSpan - 1 }]));
    let merges = 0;
    for (let k = 0; k < 400; k++) {
      const [R, C] = [3 + rnd(4), 2 + rnd(4)];
      const rows = Array.from({ length: R }, (_, r) => Array.from({ length: C }, (_, c) => `x${r}_${c}`));
      const used = new Set<string>();
      for (let m = 0; m < 3; m++) {
        const [r, c] = [rnd(R), rnd(C)];
        const [h, w] = [1 + rnd(R - r), 1 + rnd(C - c)];
        const cells = Array.from({ length: h * w }, (_, i) => [r + Math.floor(i / w), c + (i % w)]);
        if (cells.some(([y, x]) => used.has(`${y},${x}`))) continue;
        cells.forEach(([y, x], i) => { used.add(`${y},${x}`); if (i > 0) rows[y][x] = x === c ? "^^" : "<<"; });
        if (h * w > 1) merges++;
      }
      const texts = rows.flat().filter((v) => v.startsWith("x"));
      const t: TableBlock = { rows, header: true, placeholderIdx: "1" };
      const start = areas(t);
      // すべてのセルに位置で印を付ける
      t.marks = texts.map((v) => ({ shape: "rect" as const, cell: { row: start.get(v)!.r1 + 1, col: start.get(v)!.c1 + 1 }, label: v }));
      const byRow = rnd(2) === 0;
      const del = rnd(2) === 0;
      const n = byRow ? R : C;
      const first = byRow ? 1 + rnd(R - 1) : rnd(C);
      const last = Math.min(n - 1, first + rnd(2));
      const e = del ? (byRow ? deleteTableRows : deleteTableColumns)(t, first, last) : byRow ? insertTableRow(t, first) : insertTableColumn(t, first);
      if ("refused" in e) { expect(e.refused).toBe("last"); continue; }
      const move = (a: number, b: number): [number, number] | undefined => {
        const kept = Array.from({ length: b - a + 1 }, (_, i) => a + i).filter((v) => !del || v < first || v > last);
        if (kept.length === 0) return undefined;
        const at = (v: number) => (del ? (v > last ? v - (last - first + 1) : v) : v >= first ? v + 1 : v);
        return [at(kept[0]), at(kept[kept.length - 1])];
      };
      const want = new Map<string, Area>();
      for (const [v, a] of start) {
        const m = byRow ? move(a.r1, a.r2) : move(a.c1, a.c2);
        if (m) want.set(v, byRow ? { ...a, r1: m[0], r2: m[1] } : { ...a, c1: m[0], c2: m[1] });
      }
      const got = areas(e.table);
      expect([...got].sort(), JSON.stringify({ rows, byRow, del, first, last })).toEqual([...want].sort());
      expect(tableGrid(e.table.rows, true).strays).toEqual([]);
      // 印は、付けたときと同じ文字のセルの上にある
      expect((e.table.marks ?? []).map((m) => tableGrid(e.table.rows, true).at[m.cell!.row - 1][m.cell!.col - 1].text)).toEqual((e.table.marks ?? []).map((m) => m.label));
      expect(e.table.marks ?? []).toHaveLength(want.size);
      roundTrips(e.table);
    }
    expect(merges).toBeGreaterThan(200);
  });
});

describe("赤丸・赤枠の書き込み", () => {
  const DIAGRAM = "```diagram\ntype: flowchart\nnodes:\n  - id: a\n    label: 受付\n  - id: b\n    label: 完了\nedges:\n  - from: a\n    to: b\n```";
  const TABLE = "| a | b |\n| --- | --- |\n| 1 | 2 |";

  it("ラベルは書ける形に直して持つ（書き出し → 読み取りで同じ）", () => {
    const m = { shape: "rect" as const, cell: { row: 1, col: 1 } };
    expect(withLabel(m, ' 6" の\n画面 --> ')).toEqual({ ...m, label: "6' の 画面 ->" });
    expect(withLabel({ ...m, label: "x" }, " ")).toEqual(m);
  });
  it("図は箱の名前から選べる。箱の無い図は選べない", () => {
    const f = slideFigures(parseMd(`# T\n\n${DIAGRAM}`).slides[0])[0];
    expect(markableNodes(f)).toEqual([{ id: "a", label: "受付" }, { id: "b", label: "完了" }]);
    const pie = slideFigures(parseMd('# T\n\n```mermaid\npie\n  "a" : 1\n```').slides[0])[0];
    expect(markableNodes(pie)).toEqual([]);
  });
  it("画像の印は画像の中に収まる", () => {
    expect(dragMark("move", NEW_MARK_BOX, 100, -100)).toEqual({ x: 70, y: 0, w: 30, h: 30 });
    expect(dragMark("resize", NEW_MARK_BOX, 100, -100)).toEqual({ x: 35, y: 35, w: 65, h: 2 });
  });
  it("印を全部消すと、付ける前と同じ Markdown になる", () => {
    const slide = parseMd(`# T\n\n${TABLE}`).slides[0];
    const on = setFigureMarks(slide, 0, [{ shape: "circle", cell: { row: 2, col: 1 } }]);
    expect(serializeMd({ slides: [on] })).toContain("<!-- mark: circle cell=2,1 -->");
    expect(serializeMd({ slides: [setFigureMarks(on, 0, [])] })).toBe(serializeMd({ slides: [slide] }));
  });

  for (const [name, fig, mark] of [["表", TABLE, "<!-- mark: rect cell=2,1 \"x\" -->"], ["図", DIAGRAM, "<!-- mark: circle node=b -->"]]) {
    it(`本文の横の${name}の印は、書き出した Markdown（<!-- col -->）から読み戻せる`, () => {
      const deck = parseMd(`# T\n\n- 本文\n\n${fig}\n${mark}`);
      const md = serializeMd(deck);
      expect(md).toContain("<!-- col -->");
      const back = parseMdReport(md);
      expect(back.notices).toEqual([]);
      expect(serializeMd(back.deck)).toBe(md);
      expect(md).toContain(mark);
    });
  }
  it("列の中で、図や表の下に無い印は知らせる", () => {
    const r = parseMdReport(`# T\n\n<!-- col -->\n- 本文\n<!-- mark: rect cell=1,1 -->\n\n<!-- col -->\n${TABLE}\n\n後の文\n<!-- mark: rect cell=2,1 -->`);
    expect(r.notices.map((n) => n.kind)).toEqual(["mark-dropped", "mark-dropped"]);
    expect(serializeMd(r.deck)).not.toContain("mark:");
  });
});
