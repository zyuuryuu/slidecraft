// @vitest-environment jsdom
/** form-quadrant-plan.test.tsx — the settings of the 2x2 figure and of the plan chart, edited in the slide form. */
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import i18n from "../src/i18n";
import ChartTables from "../src/components/slide-form/ChartTables";
import { deleteChartRow, insertChartRow, readChartTables, setChartCell } from "../src/engine/chart-table-edit";
import { addLookList, readPlanLook, readQuadrantLook, setQuadrantLit, setQuadrantSizes } from "../src/engine/chart-look-edit";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
beforeAll(async () => { await i18n.changeLanguage("ja"); });
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  document.body.innerHTML = "";
});

const QUAD = `type: quadrant
nodes: []
quadrant:
  q1: すぐに始める # 右上
  q2: 計画する
  xLow: 始めにくい
  points:
    - { label: "1", x: 0.9, y: 0.8 }
    - { label: "2", x: 0.2, y: 0.8 }
`;
const PLAN = `type: gantt
nodes: []
gantt:
  startDate: "2027-04-01"
  style: roadmap
  tasks:
    - { name: 設計, section: 準備, start: 0, end: 90 }
    - { name: 実装, section: 開発, start: 90, end: 365 }
`;
const quad = (s: string) => parseDiagramYaml(s)!.quadrant!;
const plan = (s: string) => parseDiagramYaml(s)!.gantt!;

describe("2×2 の図", () => {
  it("円の大きさを使うと、点の表に大きさの列と、意味を書く欄が出る。やめると元に戻る", () => {
    const on = setQuadrantSizes(QUAD, true);
    expect(quad(on).points.map((p) => p.size)).toEqual([1, 1]);
    const t = readChartTables(on)!;
    expect(t.tables[0].rows[0].map((c) => c.word)).toEqual(["point", "x", "y", "size"]);
    const field = t.fields.find((f) => f.word === "sizeLabel")!;
    const named = setChartCell(on, field, "費用") as { source: string };
    expect(quad(named.source).sizeLabel).toBe("費用");
    expect(quad(setQuadrantSizes(named.source, false))).toEqual(quad(QUAD));
    const more = insertChartRow(on, 0, 3) as { source: string };
    expect(quad(more.source).points[2].size).toBe(1);
  });
  it("塗りつぶす領域を選べ、領域の名前を変えると塗りと色も付いていく", () => {
    let s = addLookList(setQuadrantLit(QUAD, "すぐに始める", true), "colors");
    expect(quad(s)).toMatchObject({ highlight: ["すぐに始める"], colors: [{ name: "すぐに始める", color: "accent2" }] });
    s = (setChartCell(s, readChartTables(s)!.fields.find((f) => f.word === "q1")!, "最優先") as { source: string }).source;
    expect(quad(s)).toMatchObject({ q1: "最優先", highlight: ["最優先"], colors: [{ name: "最優先" }] });
    s = (deleteChartRow(s, 0, 1) as { source: string }).source;
    expect(quad(s).colors).toHaveLength(1);
    expect(quad(setQuadrantLit(s, "最優先", false)).highlight).toBeUndefined();
  });
  it("一文字の変更は、その場所だけを変える", () => {
    const f = readChartTables(QUAD)!.fields.find((x) => x.word === "q1")!;
    expect(setChartCell(QUAD, f, "今すぐ")).toEqual({ source: QUAD.replace("すぐに始める", "今すぐ") });
  });
});

describe("計画の図", () => {
  it("段階と色の表を足して直せる", () => {
    expect(readPlanLook(PLAN)!.canAdd).toEqual(["phases", "colors"]);
    let s = addLookList(addLookList(PLAN, "phases"), "colors");
    expect(plan(s).phases).toEqual([{ name: "1", note: "", start: 0, end: 365 }]);
    expect(readPlanLook(s)!.canAdd).toEqual([]);
    const tables = readChartTables(s)!.tables;
    expect(tables.map((t) => t.heading)).toEqual([undefined, "phases", "colors"]);
    s = (setChartCell(s, tables[1].rows[1][1], "画面を 1 つに") as { source: string }).source;
    expect(plan(s).phases![0].note).toBe("画面を 1 つに");
  });
  it("まとまりの最後の作業を消すと、その色も消える", () => {
    const s = PLAN.replace("  tasks:", "  colors: [{name: 開発, color: accent2}, {name: 準備, color: accent1}]\n  tasks:");
    expect(plan((deleteChartRow(s, 0, 2) as { source: string }).source).colors).toEqual([{ name: "準備", color: "accent1" }]);
  });
});

async function open(start: string): Promise<() => string> {
  let now = start;
  function Form() {
    const [source, setSource] = useState(start);
    now = source;
    return <ChartTables source={source} chart={readChartTables(source)!} onSource={setSource} />;
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(<Form />));
  return () => now;
}
const check = (label: string) => act(async () => { [...document.querySelectorAll("label")].find((l) => l.textContent === label)!.querySelector("input")!.click(); });
const press = (text: string) => act(async () => { [...document.querySelectorAll("button")].find((b) => b.textContent === text)!.click(); });

describe("フォームの画面", () => {
  it("2×2 の図: 円・塗りつぶす領域・色を画面から付けられる", async () => {
    const now = await open(QUAD);
    await check("点を大きさのある円で表示");
    await check("すぐに始める");
    await press("＋ 名前ごとの色");
    expect(readQuadrantLook(now())).toMatchObject({ sizes: true, canAdd: [] });
    expect(quad(now()).highlight).toEqual(["すぐに始める"]);
    expect([...document.querySelectorAll("button")].some((b) => b.textContent === "＋ 名前ごとの色")).toBe(false);
  });
  it("計画の図: 段階の帯を足すと表が出る", async () => {
    const now = await open(PLAN);
    await press("＋ 段階の帯");
    expect([...document.querySelectorAll("span")].some((e) => e.textContent === "段階の帯")).toBe(true);
    expect(plan(now()).phases).toHaveLength(1);
  });
});
