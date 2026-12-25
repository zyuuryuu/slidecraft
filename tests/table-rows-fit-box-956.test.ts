/**
 * #956: 文字が枠に収まる表は、描いた表の下端も枠に収まる。
 * 行の下限を「枠 ÷ 行数」にしていたので、折り返す行がその上に伸び、短い行が広がったぶんだけ枠からはみ出していた。
 * 判定（tableOverflow）は文字に必要な高さだけを見るので、何も知らせなかった。
 */
import { describe, it, expect } from "vitest";
import { tableCellRects, tableRowFloorEmu, tableRowHeightsEmu } from "../src/engine/table-layout";
import { tableOverflow } from "../src/engine/table-fit";
import { tableGraphicFrameXml } from "../src/engine/table-ooxml";

const EMU = 914400;
const LONG = "この行の説明は長いので、枠の幅では一行に入りきらずに折り返して二行になります。もう少しだけ書き足しておきます。さらに続けます";
/** 見出し 1 行と本文 9 行。本文の 4 行が折り返す。 */
const ISSUE = [["項目", "説明"], ...Array.from({ length: 9 }, (_, i) => [`項目${i}`, i % 2 ? LONG : "短い"])];
const TWO_TIER = [["区分", "今期", "<<"], ["^^", "計画", "実績"], ...ISSUE.slice(1).map(([a, b]) => [a, b, "1"])];
const bottom = (rows: string[][], box: { x: number; y: number; w: number; h: number; fontSize?: number }) => {
  const last = tableCellRects(rows, box).at(-1)![0];
  return last.y + last.h - box.y;
};
const written = (rows: string[][], box: { x: number; y: number; w: number; h: number }) =>
  [...tableGraphicFrameXml(rows, true, box, 2).matchAll(/<a:tr h="(\d+)">/g)].reduce((sum, m) => sum + Number(m[1]), 0) / EMU;

describe("#956 文字が収まる表は枠にも収まる", () => {
  it.each([4.0, 4.4, 4.8])("Issue の表（枠 %s インチ）", (h) => {
    const box = { x: 0, y: 1, w: 8, h };
    expect(tableOverflow(ISSUE, box)).toBeUndefined();
    expect(bottom(ISSUE, box)).toBeLessThanOrEqual(h + 1e-4);
    expect(written(ISSUE, box)).toBeLessThanOrEqual(h + 1e-4);
  });

  it("判定と、描く表の下端がいつも一致する（R8）", () => {
    let over = 0;
    for (const rows of [ISSUE, TWO_TIER, ISSUE.slice(0, 4), ISSUE.map(([a]) => [a, a])]) {
      for (const fontSize of [undefined, 14, 20]) {
        for (let h = 0.8; h < 7; h += 0.2) {
          const box = { x: 0, y: 1, w: 8, h, fontSize };
          const spills = bottom(rows, box) > h + 1e-4;
          expect(spills, `${rows.length} 行・${h.toFixed(1)}in・${fontSize}pt`).toBe(tableOverflow(rows, box) !== undefined);
          if (spills) over++;
        }
      }
    }
    expect(over).toBeGreaterThan(0); // 本当に入りきらない表では今までどおり指摘が出る
  });
});

it("#956 全部の行が下限に収まる表の行の高さは、従来どおり枠の等分", () => {
  const rows = ISSUE.map(([a]) => [a, a]);
  expect(tableRowHeightsEmu(rows, { w: 8, h: 4 })).toEqual(rows.map(() => tableRowFloorEmu(rows, 4)));
});
