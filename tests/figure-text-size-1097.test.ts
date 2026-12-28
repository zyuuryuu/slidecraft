/**
 * figure-text-size-1097.test.ts — #1097: the text of charts and Mermaid figures is readable next to the slide's body
 * text. Every figure type is placed by the export's own plan on all bundled templates, alone and beside body text, and
 * what the shared painter draws there (preview and PPTX alike) is measured. #1094: a gantt chart is one of them.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { DiagramSpecSchema, type DiagramSpec } from "../src/engine/schema";
import { loadYaml } from "../src/engine/yaml-io";
import { parseMd } from "../src/engine/md-parser";
import { paintDiagram } from "../src/engine/diagram-painter";
import { estTextWidth, wrapToWidth, type Box, type DrawTarget, type FigureBox } from "../src/engine/draw-target";
import { nodeTextFit, nodeTextScale } from "../src/engine/diagram-node-text";
import { TEXT_LINE_EM } from "../src/engine/figure-text";
import { computeLayout } from "../src/engine/layout-engine";
import { mermaidToDiagramSpec } from "../src/engine/mermaid-to-diagram";
import { generatePptx } from "../src/engine/placeholder-filler";
import { planSlideFigures } from "../src/engine/slide-figure-ooxml";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { autoSelectLayout, loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";

const mermaid = (s: string) => "```mermaid\n" + s + "\n```";
const diagram = (s: string) => "```diagram\n" + s + "\n```";
const FLOW4 = "flowchart LR\n A[工程1の作業] -->|受け渡し| B[工程2の作業] -->|受け渡し| C[工程3の作業] -->|受け渡し| D[工程4の作業]";
const ROADMAP = "gantt\n dateFormat YYYY-MM-DD\n section 準備\n 要件定義 :a, 2026-01-05, 30d\n 設計 :b, after a, 30d\n section 開発\n 実装 :c, after b, 60d\n section 公開\n 試験 :d, after c, 30d\n 公開準備 :e, after d, 30d"; // #1094
const ARRANGED: Record<string, string> = {
  bar: diagram("type: xychart\nnodes: []\nedges: []\ntitle: 四半期の売上\nxychart:\n  ylabel: 億円\n  categories: [Q1, Q2, Q3, Q4]\n  labels: true\n  series:\n    - {kind: bar, name: 実績, values: [12, 15, 16, 18]}\n    - {kind: line, name: 計画, values: [11, 14, 17, 19]}"),
  scatter: diagram("type: scatter\nnodes: []\nedges: []\nscatter:\n  xlabel: 価格\n  ylabel: 満足度\n  series:\n    - name: 製品\n      points:\n        - {x: 1, y: 2, label: 製品A}\n        - {x: 3, y: 5, label: 製品B}"),
  radar: diagram("type: radar\nnodes: []\nedges: []\nradar:\n  max: 5\n  axes: [価格, 品質, 支援, 知名度, 技術]\n  series:\n    - {name: 自社, values: [3, 5, 4, 3, 5]}\n    - {name: 競合, values: [5, 3, 2, 4, 2]}"),
  kpi: diagram("type: kpi\nnodes: []\nedges: []\nkpi:\n  cards:\n    - {value: 14.8億, label: 売上, delta: +18%, trend: up}\n    - {value: 3.6億, label: 利益, delta: +22%, trend: up}\n    - {value: 5.2%, label: 解約率, delta: -0.6pt, trend: down}"),
  pie: mermaid('pie\n "自社" : 45\n "競合A" : 30\n "競合B" : 15\n "その他" : 10'),
  gantt: mermaid(ROADMAP),
  timeline: mermaid("timeline\n 2020 : 創業\n 2022 : 資金調達 : 製品公開\n 2024 : 海外展開\n 2026 : 上場準備"),
  sequence: mermaid("sequenceDiagram\n participant U as 利用者\n participant A as API\n participant D as DB\n U->>A: 注文確定\n A->>D: 保存\n D-->>A: 完了\n A-->>U: 完了通知"),
  journey: mermaid("journey\n section 検討\n 検索する: 4: 利用者\n 比較する: 2: 利用者\n section 購入\n 申し込む: 3: 利用者, 営業"),
  quadrant: mermaid("quadrantChart\n x-axis 低い --> 高い\n y-axis 小 --> 大\n quadrant-1 すぐ着手\n quadrant-2 計画\n quadrant-3 見送り\n quadrant-4 余力で\n 施策A: [0.3, 0.6]\n 施策B: [0.95, 0.8]"),
};

type Drawn = { text: string; pt: number; ink: Box };
function draw(spec: DiagramSpec, region?: FigureBox): { texts: Drawn[]; shapes: Box[] } {
  const texts: Drawn[] = [], shapes: Box[] = [];
  const t: DrawTarget = {
    background() {}, beginGroup() {}, endGroup() {}, wedge() {}, line() {},
    shape: (_k, b) => { shapes.push(b); },
    text: (runs, box, o) => {
      const h = runs.reduce((s, r) => s + r.fontSize / 72, 0);
      let y = box.y + (o.valign === "top" ? 0 : (box.h - h) / 2);
      for (const r of runs) {
        const w = Math.min(box.w, estTextWidth(r.text, r.fontSize) / 72);
        const x = o.align === "left" ? box.x : o.align === "right" ? box.x + box.w - w : box.x + (box.w - w) / 2;
        texts.push({ text: r.text, pt: r.fontSize, ink: { x, y, w, h: r.fontSize / 72 } });
        y += r.fontSize / 72;
      }
    },
  };
  paintDiagram(t, spec, { omitTitle: true, region });
  return { texts, shapes };
}
const minPt = (d: Drawn[]) => Math.min(...d.map((t) => t.pt));
const inside = (b: Box, f: Box) => b.x >= f.x - 1e-6 && b.y >= f.y - 1e-6 && b.x + b.w <= f.x + f.w + 1e-6 && b.y + b.h <= f.y + f.h + 1e-6;
const overlap = (a: Box, b: Box) => Math.min(a.x + a.w - b.x, b.x + b.w - a.x) > 0.01 && Math.min(a.y + a.h - b.y, b.y + b.h - a.y) > 0.01;

const DIR = resolve(__dirname, "../public/templates/slide");
const templates: { name: string; tpl: TemplateData }[] = [];
beforeAll(async () => {
  for (const f of readdirSync(DIR).filter((x) => x.endsWith(".pptx"))) templates.push({ name: f, tpl: await loadTemplate(readFileSync(resolve(DIR, f))) });
});

/** The figure of a slide as the export places it: its spec and the region it is drawn in. */
function placed(tpl: TemplateData, body: string, figure: string): { spec: DiagramSpec; region: FigureBox } {
  const deck = parseMd(`# 表紙\n\n---\n\n# 図\n\n${body}\n\n${figure}\n\n---\n\n# 終わり`);
  const slide = deck.slides[1];
  const layout = findSlideLayout(tpl, slide, autoSelectLayout(slide, 1, 3, buildCatalog(tpl)))!;
  const [fig] = planSlideFigures(slide, layout.placeholders).diagrams;
  return { spec: DiagramSpecSchema.parse(loadYaml(fig.yaml)), region: fig.region! };
}
const BESIDE = "- 売上は前年を上回った\n- 新規の顧客が増えた\n- 解約は減っている";

describe("#1097 charts and calendars on every bundled template", () => {
  it.each(Object.entries(ARRANGED))("%s: 12pt or more alone, 10pt or more beside text, inside its region, no text over another", (_n, figure) => {
    for (const { name, tpl } of templates) for (const [where, body, floor] of [["alone", "", 12], ["beside", BESIDE, 10]] as const) {
      const { spec, region } = placed(tpl, body, figure);
      const { texts, shapes } = draw(spec, region);
      const at = `${name} ${where}`;
      expect(minPt(texts), at).toBeGreaterThanOrEqual(floor - 0.01);
      for (const b of [...shapes, ...texts.map((t) => t.ink)]) expect(inside(b, region), `${at} ${JSON.stringify(b)}`).toBe(true);
      for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
        // the values of the bar and of the line above it may meet; the axis, names and legends may not
        if (/^\d+$/.test(texts[i].text) && /^\d+$/.test(texts[j].text)) continue;
        expect(overlap(texts[i].ink, texts[j].ink), `${at} ${texts[i].text} × ${texts[j].text}`).toBe(false);
      }
    }
  });
});

describe("#1097 the labels of box-and-line figures fill their boxes", () => {
  it("four steps in a row are close to the body text, and the boxes stay where they were", () => {
    for (const { name, tpl } of templates) {
      const { spec, region } = placed(tpl, "", mermaid(FLOW4));
      const labels = draw(spec, region).texts.filter((t) => t.text.startsWith("工程"));
      expect(labels, name).toHaveLength(4); // none broke into lines
      expect(minPt(labels), name).toBeGreaterThanOrEqual(14);
      const plain: Box[] = [];
      paintDiagram({ background() {}, beginGroup() {}, endGroup() {}, wedge() {}, line() {}, text() {}, shape: (_k, b) => { plain.push(b); } }, spec, { omitTitle: true, region, plainText: true });
      expect(draw(spec, region).shapes).toEqual(plain);
    }
  });

  const box = { x: 0, y: 0, w: 1.6, h: 0.6 };
  const node = (label: string, shape = "rect") => DiagramSpecSchema.parse({ type: "flowchart", nodes: [{ id: "a", label, shape }], edges: [] }).nodes[0];
  it.each([["受付", "rect"], ["申請書類の一次確認と記録", "rect"], ["承認する?", "diamond"], ["ロードバランサ", "stadium"], ["台帳", "cylinder"]])("%s (%s) fits its box", (label, shape) => {
    const fit = nodeTextFit(node(label, shape), box, 14);
    expect(fit.lines.join("")).toBe(label);
    const lines = fit.wrap ? wrapToWidth(label, fit.box.w * 72 - 2, fit.pt) : fit.lines; // as the targets break it
    for (const l of lines) expect(estTextWidth(l, fit.pt) / 72).toBeLessThanOrEqual(fit.box.w);
    expect(lines.length * fit.pt * TEXT_LINE_EM / 72).toBeLessThanOrEqual(box.h);
    expect(fit.box.x).toBeGreaterThanOrEqual(box.x);
    expect(fit.box.x + fit.box.w).toBeLessThanOrEqual(box.x + box.w + 1e-9);
  });

  it("a Latin or katakana word is not cut in two: it stays on one line", () => {
    for (const word of ["ロードバランサ", "Authentication"]) expect(nodeTextFit(node(word), { ...box, w: 0.9 }, 14).wrap).toBe(false);
  });

  it("a label breaks at the writer's own spaces", () => {
    expect(nodeTextFit(node("倉庫端末 6 倉庫 600 台"), { ...box, w: 1.1 }, 12).lines).toEqual(["倉庫端末", "6 倉庫 600 台"]);
  });

  it("where no label fits, none is drawn larger than its box", () => {
    const flat = { x: 0, y: 0, w: 0.4, h: 0.09 };
    expect(nodeTextFit(node("工程12"), flat, 18).pt * 1.2 / 72).toBeLessThanOrEqual(flat.h);
    const s = mermaidToDiagramSpec("flowchart LR\n" + Array.from({ length: 39 }, (_, i) => ` N${i}[工程${i + 1}] --> N${i + 1}[工程${i + 2}]`).join("\n"))!;
    expect(nodeTextScale(s.nodes, computeLayout(s), () => ({ font_size: 11 }), 0.9)).toBe(1);
  });

  it("one label too long for its box does not hold back the others", () => {
    const spec = (last: string) => mermaidToDiagramSpec(`flowchart LR\n A[受付] --> B[審査] --> C[${last}]`)!;
    const scale = (s: DiagramSpec) => nodeTextScale(s.nodes, computeLayout(s), () => ({ font_size: 11 }), 1);
    expect(scale(spec("申請書類の受付および内容の一次確認と記録、担当部門への差し戻しと再提出の依頼まで"))).toBeCloseTo(scale(spec("完了")), 6);
  });
});

describe("#1097 what is written into the PPTX", () => {
  const slidesOf = async (md: string, charts?: "native") => {
    const { tpl } = templates[0];
    const zip = await JSZip.loadAsync(await generatePptx(parseMd(md), tpl, undefined, charts && { charts }));
    return Promise.all(Object.keys(zip.files).filter((f) => /^ppt\/(slides|charts)\/(slide|chart)\d+\.xml$/.test(f)).map(async (f) => [f, await zip.file(f)!.async("string")] as const));
  };

  it("a straight line has a side of exactly 0, so PowerPoint does not draw it askew", async () => {
    const xml = (await slidesOf(`# 図\n\n${mermaid(FLOW4)}`)).map(([, x]) => x).join("");
    const lines = [...xml.matchAll(/<a:ext cx="(\d+)" cy="(\d+)"\/><\/a:xfrm><a:prstGeom prst="line"/g)];
    expect(lines.length).toBeGreaterThanOrEqual(3);
    for (const [, cx, cy] of lines) expect(Math.min(+cx, +cy)).toBe(0);
  });

  it("an editable chart's texts are as large as the shapes', and it has a default size for what the reader adds", async () => {
    const { tpl } = templates[0];
    for (const kind of ["bar", "radar", "scatter", "pie"]) {
      const { spec, region } = placed(tpl, BESIDE, ARRANGED[kind]);
      const drawn = new Set(draw(spec, region).texts.map((t) => Math.round(t.pt * 2) * 50));
      const xml = (await slidesOf(`# 表紙\n\n---\n\n# 図\n\n${BESIDE}\n\n${ARRANGED[kind]}\n\n---\n\n# 終わり`, "native")).find(([f]) => f.includes("charts/"))![1];
      const sizes = [...xml.slice(0, xml.indexOf("</c:chart>")).matchAll(/\bsz="(\d+)"/g)].map((m) => +m[1]);
      expect(sizes.length, kind).toBeGreaterThan(0);
      for (const sz of sizes) expect(drawn.has(sz), `${kind} ${sz} of ${[...drawn]}`).toBe(true);
      expect(xml, kind).toMatch(/<\/c:chart>(?:<c:spPr>.*?<\/c:spPr>)?<c:txPr>.*?sz="\d+".*?<\/c:txPr>/s);
    }
  });
});
