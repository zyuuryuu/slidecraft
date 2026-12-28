/**
 * mermaid-axis-name-1105.test.ts — #1105: 引用符つきの項目名が、横軸の名前として描かれない。
 * 軸の名前は、項目の `[` や範囲より前に書かれた文字だけから読む。
 */
import { describe, it, expect } from "vitest";
import { parseMermaidXychart, xychartSpecToMermaid } from "../src/engine/xychart-mermaid";

const chart = (...axes: string[]) => parseMermaidXychart(["xychart-beta", ...axes, "bar [36, 41, 47]"])!.xychart!;
const YEARS = ["2023", "2024", "2025"];

describe("#1105 Mermaid のグラフの軸の名前", () => {
  it("引用符つきの項目だけなら、軸の名前は空のまま", () => {
    const x = chart('x-axis ["2023", "2024", "2025"]', 'y-axis "件数" 0 --> 60');
    expect(x).toMatchObject({ xlabel: "", categories: YEARS, ylabel: "件数", ymin: 0, ymax: 60 });
  });

  it.each([
    ['x-axis "年度" ["2023", "2024", "2025"]', "年度"],
    ['x-axis "年度" [2023, 2024, 2025]', "年度"],
    ['x-axis 年度 ["2023", "2024", "2025"]', "年度"],
    ['x-axis 年度 [2023, 2024, 2025]', "年度"],
    ['x-axis "年度 [4月始まり]" ["2023", "2024", "2025"]', "年度 [4月始まり]"],
    ["x-axis [2023, 2024, 2025]", ""],
  ])("%s の軸の名前は「%s」", (line, name) => {
    expect(chart(line)).toMatchObject({ xlabel: name, categories: YEARS });
  });

  it.each([
    ['y-axis "売上 (億円)" 0 --> 60', "売上 (億円)", 60],
    ["y-axis 件数 0 --> 60", "件数", 60],
    ["y-axis 件数", "件数", undefined],
    ["y-axis -5 --> 60", "", 60],
  ])("%s の縦軸の名前は「%s」", (line, name, ymax) => {
    const x = chart("x-axis [a, b, c]", line);
    expect(x.ylabel).toBe(name);
    expect(x.ymax).toBe(ymax);
  });

  it("Mermaid に書き戻して読み直しても同じ", () => {
    const spec = parseMermaidXychart(["xychart-beta", 'x-axis "年度" ["2023", "2024"]', 'y-axis "件数" 0 --> 60', "bar [36, 41]"])!;
    expect(parseMermaidXychart(xychartSpecToMermaid(spec).split("\n").map((l) => l.trim()))).toEqual(spec);
  });
});
