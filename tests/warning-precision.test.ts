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
import { oncePerDeck } from "../src/engine/deck-notices";
import { parseMd } from "../src/engine/md-parser";
import { titleSpills, fitTitle } from "../src/engine/title-fit";
import { tableResolver } from "../src/engine/figure-marks-layout";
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
  /** A step slide whose first step holds `n` one-line items, on a template where the cell is `h` inches tall. */
  const step = (n: number, change: (l: TemplateData["layouts"][number]) => void = () => {}) => {
    const tpl = { ...pitch, layouts: pitch.layouts.map((l) => ({ ...l, placeholders: l.placeholders.map((x) => ({ ...x, style: { ...x.style } })) })) };
    tpl.layouts.forEach((l) => { if (l.name === "Process.3Step.Sequential") change(l); });
    const items = Array.from({ length: n }, (_, k) => `- 項目${k + 1}`).join("\n");
    return of(run(`<!-- slide: Process.3Step.Sequential -->\n# 手順\n\n<!-- step -->\n### 一\n${items}\n\n<!-- step -->\n### 二\n- 短い\n\n<!-- step -->\n### 三\n- 短い`, tpl), "body-box-overflow", "text-tight");
  };
  const holding = (lines: number, below?: number) => (l: TemplateData["layouts"][number]) => {
    for (const x of l.placeholders) {
      if (!/^Step\d$/.test(x.name)) continue;
      x.style.levelSpacing = undefined;
      x.style.levelFontSizes = undefined; // no smaller size to fall back to
      x.style.insets = { l: 0.1, r: 0.1, t: 0.05, b: 0.05 };
      x.style.h = (lines * x.style.fontSize * 1.2) / 72 + 0.1;
      if (below !== undefined && x.name === "Step2") Object.assign(x.style, { x: l.placeholders.find((q) => q.name === "Step1")!.style.x, y: l.placeholders.find((q) => q.name === "Step1")!.style.y + x.style.h + below });
    }
  };

  it("exactly as many lines as the box holds: nothing", () => expect(step(5, holding(5))).toEqual([]));
  it("one line too many over empty paper: a hint", () => {
    expect(step(6, holding(5)).map((i) => [i.id, i.level])).toEqual([["text-tight", "info"]]);
  });
  it("one line too many over other text: must be fixed", () => {
    expect(step(6, holding(5, 0.02)).map((i) => [i.id, i.level])).toContainEqual(["body-box-overflow", "warn"]);
  });
  it("two lines too many: must be fixed, and the sentence says the box, the numbers and what to do", () => {
    const [x] = step(7, holding(5));
    expect([x.id, x.level]).toEqual(["body-box-overflow", "warn"]);
    expect(x.message).toContain("（Step1）");
    expect(x.message).toContain("推定 7 行 > 枠 5 行");
    expect(x.message).toContain("短くする");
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
  const card = (color: string, n = 1) => run(`# カード\n\n\`\`\`layout\n<div style="background:white;padding:12px">${Array.from({ length: n }, (_, k) => `<p style="color:${color}">説明の文 ${k + 1}</p>`).join("")}</div>\n\`\`\``);
  const grey = (share: number) => `color-mix(in srgb, black ${share}%, white)`;
  it("contrast under 3:1 / between 3 and 4.5", () => {
    expect(of(card(grey(25)), "layout-block-fit", "layout-block-tight").map((i) => i.level)).toEqual(["warn"]);
    expect(of(card(grey(45)), "layout-block-fit", "layout-block-tight").map((i) => i.id)).toEqual(["layout-block-tight"]);
    expect(of(card(grey(85)), "layout-block-fit", "layout-block-tight")).toEqual([]);
  });
  it("the same fault on many texts is one message", () => {
    const found = of(card(grey(25), 4), "layout-block-fit");
    expect(found).toHaveLength(1);
    expect(found[0].message).toContain("ほか 3 か所");
  });
});

it("a circle on a merged cell keeps off the number in the next cell", () => {
  const table = { rows: [["項目", "今", "後", "", "目標"], ["復旧率", "61%", "72%", "<<", "95%"]], header: true } as unknown as TableBlock;
  const { resolve: place, obstacles } = tableResolver(table, { x: 1, y: 1, w: 4, h: 0.7, fontSize: 14 } as Parameters<typeof tableResolver>[1]);
  const circle = place({ shape: "circle", text: "72%" } as Parameters<typeof place>[0]) as { x: number; w: number };
  const text = obstacles.filter((o) => o.y > 1.3 && o.x > circle.x + circle.w / 2 && o.x > circle.x + 0.3).map((o) => o.x);
  for (const x of text) expect(circle.x + circle.w).toBeLessThanOrEqual(x);
});
