/**
 * mermaid-flow-syntax-1136.test.ts — #1136: 流れ図の箱と線が、書き方の違いだけで警告なしに消えない。
 * 読めない書き方が 1 つでもあれば図全体を null にし、Mermaid 自身に描かせる（一部だけの図を作らない）。
 */
import { describe, it, expect } from "vitest";
import { parseMd } from "../src/engine/md-parser";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { mermaidToDiagramSpec, diagramSpecToMermaid } from "../src/engine/mermaid-to-diagram";
import { isNested } from "../src/engine/nested-layout";

const flow = (...lines: string[]) => mermaidToDiagramSpec(["flowchart LR", ...lines].join("\n"));
const shape = (spec: ReturnType<typeof flow>) => ({
  boxes: spec!.nodes.map((n) => `${n.id}:${n.label}`),
  lines: spec!.edges.map((e) => `${e.from}>${e.to}${e.label ? `(${e.label})` : ""}${e.style?.dash ? "~" : ""}`),
});

describe("#1136 図の題名", () => {
  it("題名に「: 」があっても、スライドの図が壊れない", () => {
    const slide = parseMd("# 表紙\n\n---\n\n# x\n\n```mermaid\n---\ntitle: 売上: 上期\n---\nflowchart LR\nA --> B\n```").slides[1];
    expect(parseDiagramYaml(slide.diagram!.yaml)?.title).toBe("売上: 上期");
  });
});

describe("#1136 流れ図の書き方", () => {
  it.each<[string, string[], string[], string[]]>([
    ["矢印の前後に空白が無い", ["A[受付]-->B[審査]-->C[承認]"], ["A:受付", "B:審査", "C:承認"], ["A>B", "B>C"]],
    ["空白なしの名札", ["A-->|はい|B", "A-.->|いいえ|C"], ["A:A", "B:B", "C:C"], ["A>B(はい)", "A>C(いいえ)~"]],
    ["名札の引用符", ['A -->|"はい"| B'], ["A:A", "B:B"], ["A>B(はい)"]],
    ["線の途中の文字", ["A -- はい --> B", "B -. 差し戻し .-> A", "A == 急ぎ ==> C"], ["A:A", "B:B", "C:C"], ["A>B(はい)", "B>A(差し戻し)~", "A>C(急ぎ)"]],
    ["& で並べる", ["A & B --> C & D"], ["A:A", "B:B", "C:C", "D:D"], ["A>C", "A>D", "B>C", "B>D"]],
    ["日本語の id", ["受付 --> 審査", "審査-->承認[最終承認]"], ["受付:受付", "審査:審査", "承認:最終承認"], ["受付>審査", "審査>承認"]],
    ["- の入った id", ["step-1[受付]-->step-2[審査]"], ["step-1:受付", "step-2:審査"], ["step-1>step-2"]],
    ["名前を後の行で付ける", ["A --> B", "A[受付]", 'B["審査"]'], ["A:受付", "B:審査"], ["A>B"]],
    ["; で区切る", ["A-->B; B-->C;"], ["A:A", "B:B", "C:C"], ["A>B", "B>C"]],
    ["色の指定", ["A[受付]:::hot --> B", "classDef hot fill:#f00", "linkStyle 0 stroke:#f00", 'click A "https://example.com"'], ["A:受付", "B:B"], ["A>B"]],
    ["端の丸とばつ", ["A --o B --x C --> D"], ["A:A", "B:B", "C:C", "D:D"], ["A>B", "B>C", "C>D"]],
    ["style で始まる id", ["styleA --> endB"], ["styleA:styleA", "endB:endB"], ["styleA>endB"]],
    ["名前の中の記号", ['A["a --> b; c & d"] --> B["(注) [1]"]'], ["A:a --> b; c & d", "B:(注) [1]"], ["A>B"]],
    ["<br/> は改行", ["A[受付<br/>窓口] -->|1 日<br>以内| B"], ["A:受付\n窓口", "B:B"], ["A>B(1 日\n以内)"]],
  ])("%s", (_name, lines, boxes, edges) => {
    expect(shape(flow(...lines))).toEqual({ boxes, lines: edges });
  });

  it("1 行に全部書いた図も読む", () => {
    expect(shape(mermaidToDiagramSpec("graph LR; A-->B; B-->C")!).lines).toEqual(["A>B", "B>C"]);
  });

  it.each([["日本語の枠名", "subgraph 一次 対応", "一次 対応"], ["引用符つき", 'subgraph "一次 対応"', "一次 対応"], ["id と名前", "subgraph one [一次 対応]", "一次 対応"]])("subgraph: %s", (_n, line, label) => {
    const spec = flow(line, "A-->B", "end", "B-->C");
    expect(spec!.groups.map((g) => g.label)).toEqual([label]);
    expect(spec!.nodes.map((n) => n.group)).toEqual([spec!.groups[0].id, spec!.groups[0].id, undefined]);
  });

  it("枠につながる線は、枠そのものにつながる（#268）", () => {
    const spec = flow("subgraph one", "A", "end", "one --> B")!;
    expect(spec.edges.map((e) => [e.from, e.to])).toEqual([["one", "B"]]);
    expect(spec.groups.map((g) => g.id)).toEqual(["one"]);
    expect(spec.nodes.find((n) => n.id === "A")!.group).toBe("one");
    expect(isNested(spec)).toBe(true);
  });

  it.each([["読めない行", ["A --> B", "B ~~~ C"]], ["新しい形の指定", ["A@{ shape: cyl, label: x } --> B"]], ["行き先の無い線", ["A[受付] -->"]]])(
    "%sがあれば、一部だけの図にせず Mermaid に任せる", (_n, lines) => { expect(flow(...lines)).toBeNull(); });

  it("Mermaid に書き戻して読み直しても同じ（改行も）", () => {
    const spec = flow("subgraph g1 [一次 対応]", "A[受付<br/>窓口]", "end", "A -->|1 日<br>以内| B(審査)")!;
    const back = mermaidToDiagramSpec(diagramSpecToMermaid(spec))!;
    const byId = (s: typeof spec) => [...s.nodes].sort((a, b) => a.id.localeCompare(b.id)); // 枠の外の箱から先に書く
    expect(byId(back)).toEqual(byId(spec));
    expect(back.edges).toEqual(spec.edges);
    expect(back.groups).toEqual(spec.groups);
  });

  it.each([["日本語の id と改行", '受付[受付<br/>窓口]-->|"1 日<br/>以内"|審査'], ["数字の id", "1-->2[yes]"], ["記号の入った名前", 'a["費用: 100 # 税込"]-->b["true"]']])("スライドに書いた図を読み直しても同じ（%s）", (_n, line) => {
    const slide = parseMd(`# 表紙\n\n---\n\n# 流れ\n\n\`\`\`mermaid\nflowchart LR\n${line}\n\`\`\``).slides[1];
    expect(shape(parseDiagramYaml(slide.diagram!.yaml)!)).toEqual(shape(flow(line)));
  });
});
