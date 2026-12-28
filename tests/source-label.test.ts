/** 出典の行: 専用の枠があるテンプレートでも無いテンプレートでも「出典：」を付けて描き、本文との間を空ける。 */
import { describe, it, expect } from "vitest";
import { parseMd } from "../src/engine/md-parser";
import { withFootNotes, withNamedSource } from "../src/engine/foot-notes";

const slide = (body: string) => parseMd(`# 表紙\n\n---\n\n${body}`).slides[1];
const source = (body: string) => withFootNotes(slide(body)).placeholders.find((p) => p.idx === "source")!.paragraphs.map((p) => p.segments.map((s) => s.text).join(""));

describe("出典の名前", () => {
  it("書いていなければ付け、名乗っている値にはそのまま", () => {
    expect(source("# 表\n\n- 本文\n\nSource: 社内の集計")).toEqual(["出典：社内の集計"]);
    for (const own of ["出典: 社内の集計", "資料：社内の集計", "注：為替は 150 円で計算"]) expect(source(`# 表\n\n- 本文\n\nSource: ${own}`)).toEqual([own]);
  });
  it("日本語の無いスライドでは英語で付ける", () => {
    expect(source("# Sales\n\n- Up 12%\n\nSource: Annual report 2026")).toEqual(["Source: Annual report 2026"]);
  });
  it("注記の後に続けるときも 1 回だけ付ける", () => {
    expect(source("# 表\n\n- 本文\n\n※ 件数は上期まで\n\nSource: 社内の集計")).toEqual(["※ 件数は上期まで", "出典：社内の集計"]);
  });
  it("出典の無いスライドは同じ object のまま", () => {
    const s = slide("# 表\n\n- 本文");
    expect(withNamedSource(s)).toBe(s);
  });
});
