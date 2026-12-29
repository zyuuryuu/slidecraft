/** item-rows.test.ts — どの項目にもある「担当：」「期限：」の行を、その名前の欄で直す（item-rows・line-parts）。 */
import { describe, it, expect } from "vitest";
import { paragraphsToText, textToParagraphs } from "../src/engine/field-text";
import { readRow, writeRow, commonRows, rowsFit } from "../src/engine/item-rows";
import { joinParts, pairParts } from "../src/engine/line-parts";

describe("共通の行名", () => {
  it("行は、分けてつなぐと元の行。文・時刻・URL は「名前：内容」と読まない", () => {
    for (const l of ["売上：4.2億円", "**売上：** 4.2億円", "A — B", "a: b", "3日→1時間", "期限："]) expect(joinParts(pairParts(l)!)).toBe(l);
    for (const l of ["14:00-15:10 会議室B", "https://example.com/a", "これは文です。続き：補足", "**重要**な点を先に言う"]) expect(pairParts(l), l).toBeNull();
  });
  it("行の名前は、欄が開いている間に消えても合ったまま", () => {
    const bodies = ["- 担当：田中\n- 期限：7月", "- 担当：佐藤\n- 期限：8月"].map(textToParagraphs);
    const rows = commonRows(bodies)!;
    expect(rowsFit(rows, [writeRow(bodies[0], rows, "期限", ""), []])).toBe(true);
    expect(rowsFit(rows, [textToParagraphs("- 場所：東京"), bodies[1]])).toBe(false);
  });
  it("消すと行が無くなり、無い行は欄の順に入る。書いた人の記号は残る", () => {
    const bodies = ["- 担当: 田中\n- 期限: 7月", "- 担当: 佐藤\n- 期限: 8月", "- 期限: 9月"].map(textToParagraphs);
    const rows = commonRows(bodies)!;
    expect(rows.names).toEqual(["担当", "期限"]);
    expect(readRow(bodies[1], "担当")).toBe("佐藤");
    expect(readRow(bodies[2], "担当")).toBe("");
    const write = (b: number, name: string, v: string) => paragraphsToText(writeRow(bodies[b], rows, name, v));
    expect(write(0, "期限", "")).toBe("- 担当: 田中");
    expect(write(0, "期限", "10月")).toBe("- 担当: 田中\n- 期限: 10月");
    expect(write(2, "担当", "山本")).toBe("- 担当: 山本\n- 期限: 9月");
  });
});
