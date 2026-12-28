/**
 * warning-precision.test.ts — the review says what the slide shows. Each rule here was wrong or missing when the samples
 * were compared with the drawn slides (2026-12-28, 26,167 text boxes on 13 templates): see docs/adr/0054.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { diagnoseDeck, type DeckIssue } from "../src/engine/deck-diagnostics";
import { textBoxOverflows } from "../src/engine/body-box-fit";
import { slideBindingPlan } from "../src/engine/group-binding";
import { REVIEW_RULES, RULE_LEVEL } from "../src/engine/review-rules";
import { oncePerDeck } from "../src/engine/deck-notices";
import { parseMd } from "../src/engine/md-parser";
import { planLayoutBlock } from "../src/engine/layout-block-paint";
import type { Laid } from "../src/engine/layout-block-flex";
import { titleSpills, fitTitle } from "../src/engine/title-fit";
import { layoutMarks, markProblems, tableResolver } from "../src/engine/figure-marks-layout";
import type { Paragraph, TableBlock } from "../src/engine/slide-schema";

const p = (text: string): Paragraph => ({ segments: [{ text }] }) as Paragraph;
const COVER = "# 表紙\n\n---\n\n";
let pitch: TemplateData;
const run = (md: string, tpl = pitch) => diagnoseDeck(parseMd(COVER + md), buildCatalog(tpl), tpl.layouts, tpl.themeColors, tpl.themeFonts);
const of = (issues: DeckIssue[], ...ids: string[]) => issues.filter((i) => ids.includes(i.id ?? ""));
beforeAll(async () => {
  pitch = await loadTemplate(readFileSync(resolve(__dirname, "../public/templates/slide/セールスピッチ_Pitch_TemplateOnly.pptx")));
});

describe("text and its box", () => {
  /** A step slide whose first step holds `n` one-line items, in a cell exactly `holds` lines tall; `below` = the gap
   *  (inch) to the next cell when that one is put under it. */
  const step = (n: number, holds: number, below?: number) => {
    const name = "Process.3Step.Sequential";
    const from = pitch.layouts.find((l) => l.name === name)!;
    const cell = from.placeholders.find((x) => x.name === "Step1")!.style;
    const h = (holds * cell.fontSize * 1.2) / 72 + 0.1;
    const layout = { ...from, placeholders: from.placeholders.map((x) => {
      if (!/^Step\d$/.test(x.name)) return x;
      const under = below !== undefined && x.name === "Step2" ? { x: cell.x, y: cell.y + h + below } : {};
      return { ...x, style: { ...x.style, ...under, h, levelSpacing: undefined, insets: { l: 0.1, r: 0.1, t: 0.05, b: 0.05 } } };
    }) };
    const items = Array.from({ length: n }, (_, k) => `- 項目${k + 1}`).join("\n");
    const slide = parseMd(`<!-- slide: ${name} -->\n# 手順\n\n<!-- step -->\n### 一\n${items}\n\n<!-- step -->\n### 二\n- 短い\n\n<!-- step -->\n### 三\n- 短い`).slides[0];
    return textBoxOverflows(slide, layout, slideBindingPlan(slide, layout), new Map()).filter((o) => o.placeholder.name === "Step1");
  };

  it("exactly as many lines as the box holds: nothing", () => expect(step(5, 5)).toEqual([]));
  it("one line too many over empty paper: only a hint", () => expect(step(6, 5).map((o) => o.slight)).toEqual([true]));
  it("one line too many over other text: must be fixed", () => expect(step(6, 5, 0.02).map((o) => o.slight)).toEqual([false]));
  it("two lines too many: must be fixed", () => {
    expect(step(7, 5)).toMatchObject([{ slight: false, lines: 7, maxLines: 5, what: "本文" }]);
  });
  it("where the text ends is told too, so that text off the slide can be found", () => {
    const [o] = step(7, 5);
    const { y, fontSize } = o.placeholder.style;
    expect(o.textTop).toBeCloseTo(y + 0.05);
    expect(o.textBottom).toBeCloseTo(y + 0.05 + (7 * fontSize * 1.2) / 72);
  });
  it("the sentence says the box, the numbers and what to do; a slight one is info", () => {
    const col = (n: number) => `<!-- col -->\n${"- 狭い枠では二行か三行に折り返す長さの文章を書く\n".repeat(n)}`;
    const [x] = of(run(`# 三つの柱\n\n${col(14)}\n${col(1)}\n${col(1)}`), "body-box-overflow");
    expect(x.level).toBe("warn");
    expect(x.message).toMatch(/（Column\.3Body\.Equal）の枠（.+）に収まりません（推定 \d+ 行 > 枠 \d+ 行）。短くする/);
    expect(REVIEW_RULES).toContainEqual({ id: "text-tight", level: "info" });
  });

  it("a title is reported only when lines show outside the box, not when it lacks the estimate's margin", () => {
    const long = [p("とても長い題名".repeat(12))];
    const box = { w: 8, h: 0.9, fontSize: 28 };
    const fit = fitTitle(long, box);
    expect(fit.fits).toBe(false);
    const need = (fit.lines * fit.fontPt * 1.2) / 72;
    expect(titleSpills(long, { ...box, h: need + 0.1 }, fit)).toBe(false);
    expect(titleSpills(long, { ...box, h: need - 0.4 }, fit)).toBe(true);
  });
});

it("a heading mark drawn as it is written is reported", () => {
  const kpi = (v: string) => `# 実績\n\n<!-- kpi -->\n### 件数\n${v}\n\n<!-- kpi -->\n### 割合\n- 42%\n\n<!-- kpi -->\n### 額\n- 3 億円`;
  expect(of(run(kpi("# 37件")), "markdown-leftover").map((i) => [i.slideIndex, i.level])).toEqual([[1, "warn"]]);
  expect(of(run(kpi("- #1 の店")), "markdown-leftover")).toEqual([]);
});

describe("a fact about the template is told once per deck", () => {
  const at = (slideIndex: number, id: DeckIssue["id"], message: string): DeckIssue => ({ slideIndex, title: "", level: "info", id, message, levers: [] });
  it("the first slide keeps it, with the other slides' numbers", () => {
    const out = oncePerDeck([1, 3, 5].map((i) => at(i, "marker-layout-missing", "章扉のレイアウトが無い")));
    expect(out).toEqual([at(1, "marker-layout-missing", "章扉のレイアウトが無い。ほかに 2 枚（4・6）")]);
  });
  it("different facts, and faults of a page, stay apart", () => {
    const issues = [at(1, "unknown-layout-pin", "レイアウト「A」は"), at(2, "unknown-layout-pin", "レイアウト「B」は"), at(1, "body-overflow", "x"), at(2, "body-overflow", "x")];
    expect(oncePerDeck(issues)).toEqual(issues);
  });
});

describe("layout block: what cannot be read must be fixed, what only looks weak is a hint", () => {
  const card = (color: string, n = 1) => run(`# カード\n\n\`\`\`layout\n<div style="background:var(--bg1);padding:12px">${Array.from({ length: n }, (_, k) => `<p style="font-size:small;color:${color}">説明の文 ${k + 1}</p>`).join("")}</div>\n\`\`\``);
  const grey = (share: number) => `color-mix(in srgb, var(--tx1) ${share}%, white)`;
  it("contrast under 3:1 / between 3 and 4.5", () => {
    expect(of(card(grey(25)), "layout-block-fit", "layout-block-tight").map((i) => i.level)).toEqual(["warn"]);
    expect(of(card(grey(50)), "layout-block-fit", "layout-block-tight").map((i) => i.id)).toEqual(["layout-block-tight"]);
    expect(of(card(grey(85)), "layout-block-fit", "layout-block-tight")).toEqual([]);
  });
  it("the same fault on many texts is one message", () => {
    const found = of(card(grey(25), 4), "layout-block-fit");
    expect(found).toHaveLength(1);
    expect(found[0].message).toContain("ほか 3 か所");
  });
});

it("a circle in the first or last column stays inside the table, around its text", () => {
  const rows = [["地域", "拠点", "目標"], ["東日本", "仙台", "90%"], ["^^", "東京", "88%"]];
  const table = { kind: "table", header: true, rows } as unknown as Parameters<typeof tableResolver>[0];
  const t = tableResolver(table, { x: 1, y: 1, w: 9, h: 3 });
  for (const text of ["東日本", "88%"]) {
    const c = t.resolve({ shape: "circle", text } as Parameters<typeof t.resolve>[0]) as { x: number; y: number; w: number; h: number };
    const own = t.obstacles.find((o) => o.x >= c.x && o.x + o.w <= c.x + c.w && o.y >= c.y - 0.02 && o.y + o.h <= c.y + c.h + 0.02);
    expect(own, text).toBeDefined();
    const line = 3 / 144; // half of the 3pt outline
    expect(c.x - line, text).toBeGreaterThanOrEqual(t.figure.x - 1e-6);
    expect(c.x + c.w + line, text).toBeLessThanOrEqual(t.figure.x + t.figure.w + 1e-6);
  }
});

it("a circle on a merged cell keeps off the number in the next cell", () => {
  const table = { rows: [["項目", "今", "後", "", "目標"], ["復旧率", "61%", "72%", "<<", "95%"]], header: true } as unknown as TableBlock;
  const { resolve: place, obstacles } = tableResolver(table, { x: 1, y: 1, w: 4, h: 0.7, fontSize: 14 } as Parameters<typeof tableResolver>[1]);
  const circle = place({ shape: "circle", text: "72%" } as Parameters<typeof place>[0]) as { x: number; w: number };
  const text = obstacles.filter((o) => o.y > 1.3 && o.x > circle.x + circle.w / 2 && o.x > circle.x + 0.3).map((o) => o.x);
  for (const x of text) expect(circle.x + circle.w).toBeLessThanOrEqual(x);
});

describe("a code block longer than its box", () => {
  const code = (n: number, line = "echo step") => run(`# 手順\n\n\`\`\`bash\n${Array.from({ length: n }, (_, i) => `${line} ${i}`).join("\n")}\n\`\`\``);
  it("is reported when it runs out of the box, not when it fits", () => {
    expect(of(code(6), "body-overflow")).toEqual([]);
    expect(of(code(40), "body-overflow").map((i) => i.level)).toEqual(["warn"]);
  });
  it("counts the lines a long line wraps to", () => {
    expect(of(code(10, "x".repeat(400)), "body-overflow")).toHaveLength(1);
  });
});

describe("the label of a mark on a table", () => {
  const at = { x: 1, y: 1, w: 8, h: 2, fontSize: 14 } as Parameters<typeof tableResolver>[1];
  const marks = (rows: string[][], text: string) => {
    const table = { rows, header: true } as unknown as TableBlock;
    const t = tableResolver(table, at);
    return [{ figureBox: t.figure, marks: layoutMarks([{ shape: "circle", text, label: "要確認" }], t.figure, { resolve: t.resolve, labelBounds: { x: 0, y: 0, w: 13.33, h: 7.5 }, obstacles: t.obstacles }) }];
  };
  it("goes to a free side", () => {
    const layers = marks([["項目", "率", "備考"], ["復旧率", "72%", ""]], "72%");
    expect(markProblems(layers)).toEqual([]);
  });
  it("is reported when every side is taken and it hides a neighbour", () => {
    const long = "長い説明の文が続いて枠の幅をほとんど使い切るセルの文字です".repeat(2);
    const layers = marks([["項目", "率", "備考"], [long, "61%", long], [long, "72%", long], [long, "88%", long]], "72%");
    expect(markProblems(layers).map((i) => i.id)).toEqual(["mark-label-covers"]);
    expect(RULE_LEVEL["mark-label-covers"]).toBe("warn");
  });
});

describe("layout block: a value and its unit", () => {
  const cards = (value: string, n: number) => run(`# 指標\n\n\`\`\`layout\n<div style="display:flex; gap:16px">${Array.from({ length: n }, () => `<div style="flex:1; background:var(--bg2); padding:12px 20px"><p>売上</p><h2>${value}</h2><p>計画比 +8%</p></div>`).join("")}</div>\n\`\`\``);
  const box = { x: 0, y: 0, w: 3, h: 3 };
  const heading = (html: string, w: number) => {
    const find = (l: Laid): Laid | undefined => (l.node.t === "text" ? l : l.kids.map(find).find(Boolean));
    return find(planLayoutBlock(`<div><h2>${html}</h2></div>`, { ...box, w }, { basePt: 18 }).laid)!;
  };
  it("parted by the wrap is reported, three cards of the same value are not", () => {
    expect(of(cards("144 億円", 3), "layout-block-fit", "layout-block-tight")).toEqual([]);
    const found = of(cards("144 億円", 6), "layout-block-fit", "layout-block-tight");
    expect(found).toHaveLength(1);
    expect(found[0].message).toContain("数字と単位が 2 行に分かれます");
  });
  it("a sentence that wraps is not a value", () => {
    expect(of(cards("売上は 3 年で 1.6 倍に伸びた", 3), "layout-block-fit", "layout-block-tight")).toEqual([]);
  });
  it("one that just fits is written as a line that no app wraps", () => {
    const wide = heading("123,456 億円", 4), close = Array.from({ length: 30 }, (_, i) => 4 - i / 10).map((w) => heading("123,456 億円", w)).filter((l) => l.lines?.length === 1).pop()!;
    expect(wide.oneLine).toBe(true); // a number with its unit is one word at any width (isNumberLabel)
    expect(close.oneLine).toBe(true);
    const date = (w: number) => heading("2027 年 4 月 20 日", w);
    expect(date(6).oneLine).toBeUndefined();
    expect(Array.from({ length: 50 }, (_, i) => date(6 - i / 10)).filter((l) => l.lines?.length === 1).pop()!.oneLine).toBe(true);
  });
});

it("a chart whose text is under 10pt is a hint, not a fault", () => {
  const chart = (w: number, h: number) => run(`# 売上\n\n\`\`\`layout\n<diagram style="width:${w}px; height:${h}px">\ntype: xychart\nnodes: []\nxychart:\n  categories: [Q1, Q2, Q3, Q4]\n  series:\n    - {kind: bar, name: 売上, values: [31, 34, 37, 42]}\n</diagram>\n\`\`\``);
  expect(of(chart(900, 380), "layout-block-fit", "layout-block-tight")).toEqual([]);
  const levels = [300, 270, 240, 220, 200, 180, 160].map((w) => of(chart(w, w * 0.6), "layout-block-fit", "layout-block-tight").filter((i) => i.message.includes("図（")).map((i) => i.id)[0]);
  expect(levels).toContain("layout-block-tight");
});
