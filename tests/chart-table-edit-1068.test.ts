/**
 * chart-table-edit-1068.test.ts — グラフの名前と数字を表として読み、直した所だけを原文に書き戻す（#1068）。
 */
import { describe, it, expect } from "vitest";
import { chartNumber, deleteChartRow, deleteChartSeries, insertChartRow, insertChartSeries, readChartTables, setChartCell, type ChartEdit } from "../src/engine/chart-table-edit";
import { validateDiagramSource } from "../src/engine/mermaid-to-diagram";
import { loadDiagramYaml } from "../src/engine/diagram-yaml";

const XY = `type: xychart
nodes: []
title: 損益の推移  # 四半期
xychart:
  style: stacked
  labels: true
  highlight: [2023, 国内]
  categories: [2022, 2023, 2024]
  series:
    - kind: bar
      name: 国内
      values: [120, 80, 120]
    - { kind: bar, name: "海外", values: [-20, 80.50, 35] }
`;
const PIE = `type: pie
pie: { style: doughnut, center: "合計\\n100" }
nodes:
  - id: a
    label: 自社
    value: 60
  - id: b
    label: 他社
    value: 40
`;
const SCATTER = `type: scatter
nodes: []
scatter:
  xlabel: 価格
  sizeLabel: 売上
  series:
    - name: 当社
      points:
        - { label: A, x: 1, y: 2, size: 30 }
        - { label: B, x: 3, y: 4 }
`;
const WATERFALL = `type: xychart\nnodes: []\nxychart:\n  style: waterfall\n  totals: [期首, 期末]\n  categories: [期首, 増, 期末]\n  series:\n    - { kind: bar, values: [50, 15, 65] }\n`;

const texts = (src: string, t = 0) => readChartTables(src)!.tables[t].rows.map((r) => r.map((c) => c.word ?? c.text));
const cell = (src: string, r: number, c: number, t = 0) => readChartTables(src)!.tables[t].rows[r][c];
const done = (e: ChartEdit) => {
  if (!("source" in e)) throw new Error(e.refused);
  expect(validateDiagramSource(e.source, "yaml")).toBeNull();
  return e.source;
};

describe("#1068 読む", () => {
  it("棒グラフは 項目 × 系列", () => {
    expect(texts(XY)).toEqual([["item", "国内", "海外"], ["2022", "120", "-20"], ["2023", "80", "80.5"], ["2024", "120", "35"]]);
    expect(readChartTables(XY)!.fields.map((f) => [f.word, f.text])).toEqual([["title", "損益の推移"]]);
  });
  it("円は名前と値、散布図は点の表と系列名", () => {
    expect(texts(PIE)).toEqual([["item", "value"], ["自社", "60"], ["他社", "40"]]);
    expect(texts(SCATTER)).toEqual([["point", "x", "y", "size"], ["A", "1", "2", "30"], ["B", "3", "4", ""]]);
    expect(readChartTables(SCATTER)!.tables[0].name!.text).toBe("当社");
  });
  it("グラフでない図・読めない図は null", () => {
    expect(readChartTables("type: flowchart\nnodes:\n  - {id: a, label: A}")).toBeNull();
    expect(readChartTables("type: [")).toBeNull();
    expect(readChartTables("type: constructor")).toBeNull();
  });
});

describe("#1068 1 マスを直すと、その文字だけが変わる", () => {
  it("同じ数字が何度出ても、選んだマスだけ", () => {
    expect(done(setChartCell(XY, cell(XY, 3, 1), "95"))).toBe(XY.replace("[120, 80, 120]", "[120, 80, 95]"));
    expect(done(setChartCell(XY, cell(XY, 2, 2), "81"))).toBe(XY.replace("80.50", "81"));
    expect(done(setChartCell(XY, cell(XY, 1, 2), "5"))).toBe(XY.replace("-20", "5"));
  });
  it("系列名と題名（コメントも残る）", () => {
    expect(done(setChartCell(XY, cell(XY, 0, 2), "欧州"))).toBe(XY.replace("海外", "欧州"));
    expect(done(setChartCell(XY, readChartTables(XY)!.fields[0], "売上"))).toBe(XY.replace("損益の推移", "売上"));
  });
  it("名前を変えると、強調と合計の指定も付いてくる", () => {
    expect(done(setChartCell(XY, cell(XY, 2, 0), "2023年"))).toBe(XY.replaceAll("2023", "2023年"));
    expect(done(setChartCell(WATERFALL, cell(WATERFALL, 3, 0), "着地"))).toBe(WATERFALL.replaceAll("期末", "着地"));
  });
  it("同じ値を入れ直しても 1 文字も変わらない", () => {
    for (const src of [XY, PIE, SCATTER, WATERFALL]) {
      for (const t of readChartTables(src)!.tables) for (const c of t.rows.flat()) if (c.path && c.text !== "") expect(done(setChartCell(src, c, c.text))).toBe(src);
    }
  });
  it("円・散布図も、ほかの設定を残す", () => {
    expect(done(setChartCell(PIE, cell(PIE, 1, 1), "65"))).toBe(PIE.replace("value: 60", "value: 65"));
    expect(done(setChartCell(SCATTER, cell(SCATTER, 1, 3), "31"))).toBe(SCATTER.replace("size: 30", "size: 31"));
    expect(texts(done(setChartCell(SCATTER, cell(SCATTER, 2, 3), "9")))[2]).toEqual(["B", "3", "4", "9"]);
    expect(texts(done(setChartCell(SCATTER, cell(SCATTER, 1, 3), "")))[0]).toEqual(["point", "x", "y"]);
  });
  it("JSON の原文は JSON のまま", () => {
    const json = '{"type":"radar","nodes":[],"radar":{"axes":["速さ","安さ"],"series":[{"name":"A","values":[3,4]}]}}';
    expect(done(setChartCell(json, cell(json, 1, 0), "速度"))).toBe(json.replace("速さ", "速度"));
  });
  it("数字でないものは断る。全角・桁区切り・△ は読む", () => {
    expect(setChartCell(XY, cell(XY, 1, 1), "約百")).toEqual({ refused: "number" });
    expect(setChartCell(XY, cell(XY, 1, 1), "")).toEqual({ refused: "number" });
    expect([chartNumber("１，２５０"), chartNumber("△3.5"), chartNumber("−4"), chartNumber("12%"), chartNumber("0x10")]).toEqual([1250, -3.5, -4, null, null]);
  });
});

describe("#1068 行と系列の追加・削除", () => {
  const settings = (src: string) => (loadDiagramYaml(src) as { xychart: Record<string, unknown> }).xychart;
  it("行：数字がずれず、設定が残る", () => {
    const added = done(insertChartRow(XY, 0, 2));
    expect(texts(added)).toEqual([["item", "国内", "海外"], ["2022", "120", "-20"], ["", "0", "0"], ["2023", "80", "80.5"], ["2024", "120", "35"]]);
    expect(settings(added)).toMatchObject({ style: "stacked", labels: true, highlight: ["2023", "国内"] });
    const removed = done(deleteChartRow(XY, 0, 2));
    expect(texts(removed).map((r) => r[0])).toEqual(["item", "2022", "2024"]);
    expect(settings(removed).highlight).toEqual(["国内"]);
  });
  it("系列：隣と同じ描き方で足す。最後の 1 つは消せない", () => {
    const added = done(insertChartSeries(XY, 3));
    expect(texts(added)[0]).toEqual(["item", "国内", "海外", ""]);
    expect((settings(added).series as { kind: string }[])[2].kind).toBe("bar");
    const one = done(deleteChartSeries(XY, 1));
    expect(texts(one)[0]).toEqual(["item", "海外"]);
    expect(deleteChartSeries(one, 1)).toEqual({ refused: "last" });
  });
  it("値の足りない系列に行を足しても、ほかの値はそのまま", () => {
    const short = "type: radar\nnodes: []\nradar:\n  axes: [a, b, c]\n  series:\n    - { name: A, values: [1] }\n";
    expect(texts(done(insertChartRow(short, 0, 4))).slice(1).map((r) => r[1])).toEqual(["1", "0", "0", "0"]);
    expect(texts(done(setChartCell(short, cell(short, 3, 1), "7"))).slice(1).map((r) => r[1])).toEqual(["1", "0", "7"]);
  });
  it("円・散布図・象限・カード・ガント", () => {
    expect(texts(done(insertChartRow(PIE, 0, 3)))[3]).toEqual(["", "0"]);
    expect(texts(done(insertChartRow(SCATTER, 0, 1)))[1]).toEqual(["", "0", "0", "1"]);
    const q = "type: quadrant\nnodes: []\nquadrant:\n  points:\n    - { label: A, x: 0.2, y: 0.8 }\n";
    expect(texts(done(setChartCell(q, cell(q, 1, 1), "0.3")))[1]).toEqual(["A", "0.3", "0.8"]);
    const k = "type: kpi\nnodes: []\nkpi:\n  cards:\n    - { value: 120, label: 売上, trend: up }\n";
    expect(done(setChartCell(k, cell(k, 1, 1), "130億"))).toBe(k.replace("120", "130億"));
    const g = "type: gantt\nnodes: []\ngantt:\n  tasks:\n    - { name: 設計, start: 0, end: 5 }\n";
    expect(done(setChartCell(g, cell(g, 1, 2), "6"))).toBe(g.replace("end: 5", "end: 6"));
    expect(deleteChartRow(g, 0, 1)).toEqual({ refused: "last" });
  });
});
