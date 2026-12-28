/**
 * figure-alt-1120.test.ts — #1120: 書き出した図・グラフ・表の一番外側の図形に、代替テキスト（descr）と読める名前があり、
 * 中の日本語が日本語（ja-JP）と記録されること。
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { JSDOM } from "jsdom";
import JSZip from "jszip";
import { parseMd } from "../src/engine/md-parser";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { generatePptx } from "../src/engine/placeholder-filler";
import { ALT_MAX, diagramAlt, figureNamer, mermaidPictureAlt, tableAlt } from "../src/engine/figure-alt";
import { langAttr, markJapaneseRuns } from "../src/engine/text-lang";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { mermaidToDiagramSpec } from "../src/engine/mermaid-to-diagram";
import { DiagramSpecSchema, VALID_TYPES } from "../src/engine/schema";
import { DIAGRAM_TYPES_WITH_NUMBERS } from "./helpers/chart-samples-1068";

const nodes = (type: string) => `type: ${type}\nnodes:\n  - { id: a, label: 受付 }\n  - { id: b, label: 審査 }\nedges:\n  - { from: a, to: b, label: 申請 }`;
const SOURCE: Record<string, string> = {
  ...DIAGRAM_TYPES_WITH_NUMBERS,
  flowchart: nodes("flowchart"), network: nodes("network"), orgchart: nodes("orgchart"), sequence: nodes("sequence"),
  timeline: "type: timeline\nnodes:\n  - { id: a, label: 2024年, attributes: [創業] }",
  journey: "type: journey\nnodes:\n  - { id: a, label: 検索, value: 4 }",
};
const fence = (lang: string, body: string) => `\`\`\`${lang}\n${body}\n\`\`\``;
const deckOf = (...slides: string[]) => parseMd(["# 表紙", ...slides.map((s, i) => `# 見出し ${i}\n\n${s}`)].join("\n\n---\n\n") + "\n");

let tpl: TemplateData;
beforeAll(async () => {
  tpl = await loadTemplate(readFileSync(resolve(__dirname, "../public/templates/slide/技術報告_スタンダード水色_TemplateOnly.pptx")));
});

/** Slide 2, 3 … of the export, parsed. */
async function slidesOf(slides: string[], charts: "shapes" | "native"): Promise<Document[]> {
  const zip = await JSZip.loadAsync(await generatePptx(deckOf(...slides), tpl, undefined, { charts }));
  return Promise.all(slides.map(async (_, i) => new JSDOM(await zip.file(`ppt/slides/slide${i + 2}.xml`)!.async("string"), { contentType: "text/xml" }).window.document));
}
/** The outermost figures of a slide: [name, descr]. */
const figuresOf = (doc: Document) => [...doc.getElementsByTagName("p:spTree")[0].children]
  .filter((el) => ["p:grpSp", "p:graphicFrame", "p:pic"].includes(el.tagName))
  .map((el) => el.getElementsByTagName("p:cNvPr")[0])
  .map((c) => [c.getAttribute("name"), c.getAttribute("descr")]);
const JA = /[ぁ-んァ-ヶ一-龠]/;

describe("#1120 書き出した図・グラフ・表の代替テキスト", () => {
  it("図の種類をすべて見ている", () => {
    expect(Object.keys(SOURCE).sort()).toEqual([...VALID_TYPES].sort());
  });

  it.each(["shapes", "native"] as const)("全種類の図と表に、名前と代替テキストがある（charts: %s）", async (charts) => {
    const types = Object.keys(SOURCE);
    const docs = await slidesOf([...types.map((t) => fence("diagram", SOURCE[t])), "| 指標 | 値 |\n|---|---|\n| 売上 | 120 |"], charts);
    docs.forEach((doc, i) => {
      const expected = i < types.length ? diagramAlt(parseDiagramYaml(SOURCE[types[i]])!) : tableAlt([["指標", "値"], ["売上", "120"]], true);
      expect(figuresOf(doc)).toEqual([[`${expected.kind} 1`, expected.descr]]);
      expect(expected.descr.length).toBeGreaterThan(expected.kind.length); // says more than the kind
      const ids = [...doc.getElementsByTagName("p:cNvPr")].map((c) => c.getAttribute("id"));
      expect(new Set(ids).size).toBe(ids.length);
    });
  });

  it.each(["shapes", "native"] as const)("日本語の文字に en-US が残らず、英数字だけの文字は en-US のまま（charts: %s）", async (charts) => {
    const doughnut = "type: pie\npie: { style: doughnut, center: 合計 }\nnodes:\n  - { id: a, label: 国内, value: 60 }";
    const docs = await slidesOf([...Object.values(SOURCE), doughnut].map((s) => fence("diagram", s)).concat("| 指標 | Q1 |\n|---|---|\n| **売上** 高 | 120 |"), charts);
    let japanese = 0;
    for (const run of docs.flatMap((d) => [...d.getElementsByTagName("a:r")])) {
      const rPr = run.getElementsByTagName("a:rPr")[0];
      const text = run.getElementsByTagName("a:t")[0].textContent!;
      if (!rPr?.hasAttribute("lang")) continue; // the body text leaves the language to the reader's PowerPoint
      if (JA.test(text)) { japanese++; expect([text, rPr.getAttribute("lang"), rPr.getAttribute("altLang")]).toEqual([text, "ja-JP", "en-US"]); }
    }
    expect(japanese).toBeGreaterThan(10);
    const q1 = docs.at(-1)!.getElementsByTagName("a:tc")[1].getElementsByTagName("a:rPr")[0];
    expect([q1.getAttribute("lang"), q1.hasAttribute("altLang")]).toEqual(["en-US", false]);
  });

  it("同じ種類は番号で分かれ、Mermaid の状態図は状態図と呼ばれる", async () => {
    const [doc] = await slidesOf([`${fence("diagram", SOURCE.flowchart)}\n\n${fence("diagram", SOURCE.flowchart)}`], "shapes");
    expect(figuresOf(doc).map(([n]) => n)).toEqual(["流れ図 1", "流れ図 2"]);
    const [state] = await slidesOf([fence("mermaid", "stateDiagram-v2\n  state \"受付\" as a\n  state \"完了\" as b\n  [*] --> a\n  a --> b")], "shapes");
    expect(figuresOf(state)).toEqual([["状態図 1", "状態図。受付、完了"]]);
  });
});

describe("#1120 代替テキストの文", () => {
  const alt = (yaml: string) => diagramAlt(parseDiagramYaml(yaml)!).descr;

  it("種類と中身を言う", () => {
    expect(alt(SOURCE.flowchart)).toBe("流れ図。受付、審査");
    expect(alt(SOURCE.sequence)).toBe("シーケンス図。受付、審査。やりとり: 申請");
    expect(alt("type: pie\nnodes:\n  - { id: a, label: 国内, value: 60 }\n  - { id: b, label: 海外, value: 40 }")).toBe("円グラフ。国内 60、海外 40");
    expect(alt("type: xychart\nnodes: []\nxychart:\n  ylabel: 億円\n  categories: [1月, 2月]\n  series:\n    - { kind: bar, name: 売上, values: [10, -2.5] }")).toBe("棒グラフ。縦軸は億円。売上: 1月 10、2月 -2.5");
    expect(alt("type: xychart\nnodes: []\nxychart:\n  ylabel: 億円\n  horizontal: true\n  categories: [A]\n  series:\n    - { kind: bar, values: [10] }")).toBe("横棒グラフ。横軸は億円。A 10");
    expect(alt("type: quadrant\nnodes: []\nquadrant:\n  xLow: 低\n  xHigh: 高\n  q1: 優先\n  points:\n    - { label: 甲, x: 0.9, y: 0.9 }\n    - { label: 乙, x: 0.1, y: 0.2 }")).toBe("四象限の図。横軸は低から高まで。甲（優先）、乙（左下）");
    expect(alt("type: xychart\nnodes: []\nxychart:\n  categories: [Q1]\n  series:\n    - { kind: bar, values: [1] }\n    - { kind: line, values: [2] }")).toBe("複合グラフ。棒: Q1 1。折れ線: Q1 2");
    // 目標の印（#1126）は棒に付く印なので、グラフの種類は変えない。
    expect(alt("type: xychart\nnodes: []\nxychart:\n  categories: [Q1]\n  series:\n    - { kind: bar, values: [1] }\n    - { kind: target, values: [2] }")).toBe("棒グラフ。棒: Q1 1。目標: Q1 2");
    expect(alt("type: kpi\nnodes: []\nkpi:\n  cards:\n    - { value: 120億, label: 売上, delta: +10% }")).toBe("数字カード。売上 120億（+10%）");
  });

  it("表は大きさ・見出し・各行の先頭を言い、結合の記号と書式の記号は読まない", () => {
    expect(tableAlt([["区分", "<<", "値"], ["**国内**", "東", "1"], ["^^", "西", "2"]], true).descr).toBe("表。2 行 3 列。見出し: 区分、値。1 列目: 国内");
    expect(tableAlt([["a", "b"]], false).descr).toBe("表。1 行 2 列。1 列目: a");
  });

  it("長いときは上限で切って残りの件数を言い、後の系列も消えない", () => {
    const spec = DiagramSpecSchema.parse({ type: "xychart", nodes: [], xychart: { categories: Array.from({ length: 40 }, (_, i) => `項目その${i}`), series: ["甲", "乙", "丙"].map((name) => ({ kind: "line", name, values: Array(40).fill(12345) })) } });
    const { descr } = diagramAlt(spec);
    expect(descr.length).toBeLessThanOrEqual(ALT_MAX);
    for (const s of ["甲: ", "乙: ", "丙: "]) expect(descr).toContain(s);
    expect(descr.match(/、ほか \d+ 件/g)).toHaveLength(3);
  });

  it("絵になる Mermaid 図は、絵の中の文字を言う", () => {
    const svg = `<svg><style>text{x:1}</style><text><tspan>初回</tspan><tspan> の記録</tspan></text><foreignObject><div>A &amp; B</div></foreignObject><text>A &amp; B</text></svg>`;
    expect(mermaidPictureAlt("gitGraph\n  commit", svg)).toEqual({ kind: "Git の履歴図", descr: "Git の履歴図。初回 の記録、A & B" });
  });

  it("DiagramSpec だけになったクラス図も、クラス図と呼ぶ", () => {
    const spec = mermaidToDiagramSpec("classDiagram\n  class Order {\n    +int id\n  }\n  class Customer {\n    +int id\n  }")!;
    expect(diagramAlt(spec).kind).toBe("クラス図");
  });
});

describe("#1120 XML の書き換え", () => {
  it("名前と文は XML として逃がす。まとまっていない図形には付けない", () => {
    const named = figureNamer();
    expect(named(`<p:grpSp><p:cNvPr id="7000" name="g7000"/><p:cNvPr id="2" name="x"/>`, { kind: "図", descr: `a "<$&` }))
      .toBe(`<p:grpSp><p:cNvPr id="7000" name="図 1" descr="a &quot;&lt;$&amp;"/><p:cNvPr id="2" name="x"/>`);
    expect(named(`<p:sp><p:cNvPr id="2" name="x"/>`, { kind: "図", descr: "a" })).toBe(`<p:sp><p:cNvPr id="2" name="x"/>`);
  });

  it("段落の終わりは最後の文字の言語に合わせる", () => {
    const p = (a: string, b: string, end: string) => `<a:p><a:r><a:rPr ${a}/><a:t>ABC</a:t></a:r><a:r><a:rPr ${b}/><a:t>売上</a:t></a:r><a:endParaRPr ${end} dirty="0"/></a:p>`;
    const [en, ja] = [langAttr("ABC"), langAttr("売上")];
    expect(markJapaneseRuns(p(en, en, en))).toBe(p(en, ja, ja));
  });
});
