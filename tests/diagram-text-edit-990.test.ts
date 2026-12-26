/** diagram-text-edit-990.test.ts — #990: 図の箱の名前・矢印の文字を、元の書き方のまま 1 か所だけ直す。 */
import { describe, it, expect } from "vitest";
import { readDiagramTexts, setDiagramText, type DiagramTextTarget } from "../src/engine/diagram-text-edit";
import { applyDiagramEditOps } from "../src/engine/diagram-edit-ops";
import { loadYaml } from "../src/engine/yaml-io";

const BLOCK = "type: flowchart # 流れ\nnodes:\n  - id: a\n    label: 受付 # 入口\n    sublabel: 窓口\n  - id: b\n    label: 受付\n\nedges:\n  - from: a\n    to: b\n    label: 渡す\n  - from: a\n    to: b\n";
const FLOW = 'type: sequence\nnodes:\n  - {id: U, label: あなた}\n  - {id: A, label: "AI, アプリ", sublabel: x}\nedges:\n  - {from: U, to: A, label: 頼む}\n  - {from: U, to: A, label: 頼む}\n';
const JSON_SRC = '{\n  "type": "flowchart",\n  "nodes": [{ "id": "a", "label": "受付" }, { "id": "b", "label": "完了" }],\n  "edges": [{ "from": "a", "to": "b" }]\n}';
const node = (index: number, key: "label" | "sublabel" = "label"): DiagramTextTarget => ({ list: "nodes", index, key });
const edge = (index: number): DiagramTextTarget => ({ list: "edges", index, key: "label" });

describe("その文字だけが変わる", () => {
  it.each([
    ["同じ名前の箱の 2 つ目", BLOCK, node(1), "完了", BLOCK.replace("label: 受付\n\n", "label: 完了\n\n")],
    ["コメントの前", BLOCK, node(0), "入口", BLOCK.replace("受付 #", "入口 #")],
    ["補足を消す", BLOCK, node(0, "sublabel"), "", BLOCK.replace("    sublabel: 窓口\n", "")],
    ["補足を足す", BLOCK, node(1, "sublabel"), "済", BLOCK.replace("label: 受付\n\n", "label: 受付\n    sublabel: 済\n\n")],
    ["矢印の文字を足す", BLOCK, edge(1), "戻す", BLOCK + "    label: 戻す\n"],
    ["1 行で書いた箱", FLOW, node(0), "利用者", FLOW.replace("あなた", "利用者")],
    ["引用符つき", FLOW, node(1), "別, 名", FLOW.replace("AI, アプリ", "別, 名")],
    ["同じ両端の矢印の 2 本目", FLOW, edge(1), "直す", FLOW.replace(/頼む}\n$/, "直す}\n")],
    ["1 行で書いた補足を消す", FLOW, node(1, "sublabel"), "", FLOW.replace(", sublabel: x", "")],
    ["1 行で書いた箱に補足を足す", FLOW, node(0, "sublabel"), "人", FLOW.replace("label: あなた", "label: あなた, sublabel: 人")],
    ["JSON", JSON_SRC, node(1), "済", JSON_SRC.replace("完了", "済")],
    ["JSON に足す", JSON_SRC, edge(0), "次", JSON_SRC.replace('"to": "b"', '"to": "b", "label": "次"')],
  ])("%s", (_n, src, t, v, want) => {
    expect(setDiagramText(src, t, v)).toBe(want);
  });
  it("同じ文字・範囲外・読めない原文では何も変わらない", () => {
    expect(setDiagramText(BLOCK, node(0), "受付")).toBe(BLOCK);
    expect(setDiagramText(BLOCK, node(9), "x")).toBe(BLOCK);
    expect(setDiagramText("nodes: [", node(0), "x")).toBe("nodes: [");
    expect(readDiagramTexts("nodes: [")).toBeNull();
  });
});

describe("どんな文字でも、入れたとおりに読める", () => {
  const VALUES = ["a: b", "#1", "123", "true", "", "- x", "[a]", 'say "hi"', "it's", "a, b", "2 行\n目", "null", "*x", "x #y", " 前後 ", "label: 罠"];
  for (const [name, src] of Object.entries({ BLOCK, FLOW, JSON_SRC })) {
    it(name, () => {
      for (const v of VALUES) for (const t of [node(0), node(1), node(1, "sublabel"), edge(0)]) {
        const out = setDiagramText(src, t, v);
        const before = readDiagramTexts(src)!;
        const after = readDiagramTexts(out)!;
        const got = t.list === "nodes" ? after.nodes[t.index][t.key] : after.edges[t.index].label;
        expect(got, `${JSON.stringify(v)} → ${out}`).toBe(v);
        // ほかの文字は変わらない
        if (t.list === "nodes") before.nodes[t.index][t.key] = v; else before.edges[t.index].label = v;
        expect(after).toEqual(before);
      }
    });
  }
});

it("AI の nodeUpdate / edgeUpdate と同じ図になる（R8）", () => {
  const slide = { layout: "auto", placeholders: [], diagram: { yaml: BLOCK, placeholderIdx: "1" } };
  const viaOps = (ops: Parameters<typeof applyDiagramEditOps>[1]) => loadYaml(applyDiagramEditOps(slide, ops).slide.diagram!.yaml);
  expect(loadYaml(setDiagramText(BLOCK, node(1), "完了"))).toEqual(viaOps([{ op: "nodeUpdate", id: "b", label: "完了" }]));
  expect(loadYaml(setDiagramText(BLOCK, node(1, "sublabel"), "済"))).toEqual(viaOps([{ op: "nodeUpdate", id: "b", sublabel: "済" }]));
  expect(loadYaml(setDiagramText(BLOCK, edge(0), "送る"))).toEqual(viaOps([{ op: "edgeUpdate", from: "a", to: "b", label: "送る" }]));
});
