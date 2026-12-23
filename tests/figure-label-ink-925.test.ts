/**
 * #925: 図の線の薄い灰色（#94A3B8）を文字にも使っていたのを直す。シーケンス図のメッセージ・枠の条件文、グループの名前、
 * 線種だけ指定した矢印のラベルは、その文字の後ろの色（グループの塗り、無ければスライドの地）で読める色にする。
 * 線と枠の色・利用者が選んだ色は変えない。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { renderDiagramToSvg } from "../src/engine/svg-writer";
import { DiagramSpecSchema } from "../src/engine/schema";
import { labelInk } from "../src/engine/diagram-label-ink";
import { figureTheme } from "../src/engine/figure-backdrop";
import { generatePptx } from "../src/engine/placeholder-filler";
import { loadTemplate, findLayout } from "../src/engine/template-loader";
import { contrastRatio } from "../src/engine/layout-block-paint";
import { parseMd } from "../src/engine/md-parser";
import { extractDeck } from "../scripts/visual-check/lib/pptx-structure.mjs";
import { lowContrast } from "../scripts/visual-check/lib/pptx-checks.mjs";

const GREY = "#94A3B8";
const ink = (svg: string, label: string) => {
  const c = svg.match(new RegExp(`fill="#?([0-9A-Fa-f]{6})"[^>]*>${label}<`))?.[1];
  if (!c) throw new Error(`no text run "${label}"`);
  return `#${c.toUpperCase()}`;
};
const draw = (spec: object, page: string) =>
  renderDiagramToSvg(DiagramSpecSchema.parse(spec), { transparent: true, omitTitle: true, theme: figureTheme(page) });
const node = (id: string, group?: string) => ({ id, label: id, ...(group ? { group } : {}) });
const SEQUENCE = {
  type: "sequence", nodes: [node("a"), node("b")],
  edges: [{ from: "a", to: "b", label: "MSG" }, { from: "b", to: "b", label: "SELF" }, { from: "b", to: "a", label: "BACK", style: { dash: true } }],
  fragments: [{ kind: "alt", label: "COND", from: 0, to: 2, dividers: [{ at: 1, label: "OTHER" }] }],
};
const flow = (edgeStyle: object | undefined, ...groups: object[]) => ({
  type: "flowchart", direction: "LR", nodes: [node("a", "g"), node("b", "g")],
  edges: [{ from: "a", to: "b", label: "EDGE", ...(edgeStyle ? { style: edgeStyle } : {}) }],
  groups: groups.length ? groups : [{ id: "g", label: "GROUP" }],
});

describe.each(["#FFFFFF", "#F2ECE3", "#232328"])("#925 on a %s page", (page) => {
  it("sequence: messages and fragment conditions are readable", () => {
    const svg = draw(SEQUENCE, page);
    for (const l of ["MSG", "SELF", "BACK", "COND", "OTHER"]) expect(contrastRatio(ink(svg, l), page), l).toBeGreaterThanOrEqual(4.5);
    expect(svg).toContain(GREY); // the lines keep their grey
  });

  it("group name is readable, and so is the label of an edge styled without a colour", () => {
    for (const style of [undefined, { dash: true }]) {
      const svg = draw(flow(style), page);
      for (const l of ["GROUP", "EDGE"]) expect(contrastRatio(ink(svg, l), page), l).toBeGreaterThanOrEqual(4.5);
      expect(svg).toContain(GREY);
    }
  });

  it("on a filled group both are judged on that fill, inherited by a nested group", () => {
    for (const fill of ["#F8FAFC", "#1E2761"]) {
      const outer = { id: "o", label: "OUTER", style: { fill } };
      const svg = draw(flow({ dash: true }, outer, { id: "g", label: "GROUP", parent: "o" }), page);
      for (const l of ["OUTER", "GROUP", "EDGE"]) expect(contrastRatio(ink(svg, l), fill), `${l} on ${fill}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("a label that reaches onto a node box is judged on the box", () => {
    // labels are placed clear of the boxes since #875, so the rule itself is asked for a point on the (navy) node
    const drawn = { spec: DiagramSpecSchema.parse(flow({ dash: true })), groups: new Map(), nodes: [{ x: 1, y: 1, w: 2, h: 1, fill: "#1E2761" }] };
    expect(contrastRatio(labelInk(undefined, { x: 2, y: 1.5 }, drawn, figureTheme(page)), "#1E2761")).toBeGreaterThanOrEqual(4.5);
    // the 0.2in gap between grouped nodes: the label sits beside the line, on the page
    const tight = draw({ ...flow({ dash: true }), direction: "TB" }, page);
    expect(contrastRatio(ink(tight, "EDGE"), page)).toBeGreaterThanOrEqual(4.5);
    // room enough: the label sits on the page
    const wide = draw({ ...flow({ dash: true }), direction: "TB", nodes: [node("a"), node("b")], groups: [], layout: { v_gap: 1.5 } }, page);
    expect(contrastRatio(ink(wide, "EDGE"), page)).toBeGreaterThanOrEqual(4.5);
  });

  it("a colour the user chose stays", () => {
    const svg = draw(flow({ color: "#FF0000" }, { id: "g", label: "GROUP", style: { border: "#00AA00" } }), page);
    expect([ink(svg, "EDGE"), ink(svg, "GROUP")]).toEqual(["#FF0000", "#00AA00"]);
  });
});

describe("#925 PPTX: every bundled template", () => {
  const DIR = resolve(__dirname, "../public/templates/slide");
  const PIN = "Content.1Body.Single";
  const md = (yaml: string) => `<!-- slide: ${PIN} -->\n# 図\n\n\`\`\`diagram\n${yaml}\n\`\`\`\n`;
  const DECK = [
    md("type: sequence\nnodes:\n  - {id: a, label: 画面}\n  - {id: b, label: 決済}\nedges:\n  - {from: a, to: b, label: 注文確定}\n  - {from: b, to: a, label: 完了通知, style: {dash: true}}"),
    md("type: flowchart\ndirection: TB\nnodes:\n  - {id: a, label: 注文, group: g}\n  - {id: b, label: 在庫, group: g}\nedges:\n  - {from: a, to: b, label: 在庫引当, style: {dash: true}}\ngroups:\n  - {id: g, label: コアサービス}"),
  ].join("\n---\n\n");
  const hexes = (solid?: string, gradient?: string) => [...(gradient ?? "").matchAll(/#([0-9a-f]{6})\b/gi)].map((m) => m[1]).concat(solid ?? []);

  it.each(readdirSync(DIR).filter((f) => f.endsWith(".pptx")))("%s: no low-contrast text", async (file) => {
    const tpl = await loadTemplate(readFileSync(resolve(DIR, file)));
    const layout = findLayout(tpl, PIN)!;
    const panel = layout.decorations.find((d) => d.w > 8 && d.h > 4); // Executive's card
    const behind = panel ? hexes(panel.color, panel.gradient) : hexes(layout.background ?? tpl.masterBgColor, layout.backgroundGradient ?? tpl.masterBackgroundGradient);
    const deck = extractDeck(new Uint8Array(await generatePptx(parseMd(DECK), tpl)));
    expect(deck.slides).toHaveLength(2);
    for (const slide of deck.slides) for (const background of behind) {
      const low = lowContrast({ ...slide, decorations: [], background });
      expect(low.map((x: { s: { text: string }; ratio: number }) => `${x.s.text} ${x.ratio.toFixed(2)} on ${background}`)).toEqual([]);
    }
  });
});
