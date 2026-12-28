/**
 * figure-text-lost-1118.test.tsx — #1118: text written in a figure is drawn or reported, never dropped in silence. Two
 * pies titled 2024年度 / 2025年度 used to come out with neither title and no warning.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { parseMd } from "../src/engine/md-parser";
import { loadTemplate, autoSelectLayout, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { generatePptx } from "../src/engine/placeholder-filler";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { byImportance } from "../src/engine/review-rules";
import { figureRegions } from "../src/engine/visual-placement";
import { figureDrawRegion } from "../src/engine/figure-draw-region";
import { VALID_TYPES } from "../src/engine/schema";
import { SlideCard } from "../src/components/SlidePreview";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith("_TemplateOnly.pptx"));
const load = (file: string) => loadTemplate(readFileSync(resolve(DIR, file)));
const PITCH = FILES.find((f) => f.includes("Pitch"))!;

const fence = (yaml: string) => `\`\`\`diagram\n${yaml.trim()}\n\`\`\`\n`;
const pie = (title: string, extra = "") => `type: pie\n${title ? `title: ${title}\n` : ""}${extra}nodes:\n  - { id: a, label: 国内, value: 60 }\n  - { id: b, label: 海外, value: 40 }`;
const two = (a: string, b: string, head = "売上の内訳") => `# ${head}\n\n${fence(a)}\n${fence(b)}`;

async function slideTexts(tpl: TemplateData, md: string, charts?: "native"): Promise<{ all: string; slide: string; zip: JSZip }> {
  const zip = await JSZip.loadAsync(await generatePptx(parseMd(md), tpl, undefined, { charts }));
  const read = async (re: RegExp) => (await Promise.all(Object.keys(zip.files).filter((n) => re.test(n)).map((n) => zip.file(n)!.async("string")))).join("");
  const texts = (xml: string) => [...xml.matchAll(/<(?:a:t|c:v)>([^<]*)</g)].map((m) => m[1]).join("");
  const slide = await read(/^ppt\/slides\/slide\d+\.xml$/);
  return { slide, all: texts(slide + await read(/^ppt\/charts\/chart\d+\.xml$/)), zip };
}
const lost = (tpl: TemplateData, md: string) =>
  diagnoseDeck(parseMd(md), buildCatalog(tpl), tpl.layouts, tpl.themeColors).filter((i) => i.id === "figure-text-lost").map((i) => i.message);

/** Every text field a figure can have, each with a mark of its own. */
const MARKS = ["題名印", "項目印", "補足印", "属性印", "操作印", "線印", "枠印", "帯印", "分岐印", "区切印", "覚書印",
  "左印", "右印", "下印", "上印", "象一印", "象二印", "象三印", "象四印", "座印", "作業印", "工程印", "横軸印", "縦軸印", "月印", "系列印", "列二印",
  "散横印", "散縦印", "泡印", "群一印", "群二印", "散点印", "輻印", "多角印", "多二印", "値印", "札印", "差印"];
const everything = (type: string) => `
type: ${type}
title: 題名印
nodes:
  - { id: a, label: 項目印, sublabel: 補足印, attributes: [属性印], methods: [操作印], value: 3, group: g, lane: l }
  - { id: b, label: 次, value: 2, group: g, lane: l }
edges:
  - { from: a, to: b, label: 線印 }
groups:
  - { id: g, label: 枠印 }
lanes:
  - { id: l, label: 帯印 }
fragments:
  - { kind: alt, label: 分岐印, from: 0, to: 0, dividers: [{ at: 0, label: 区切印 }] }
notes:
  - { text: 覚書印, placement: over, participants: [a], at: 0 }
quadrant: { xLow: 左印, xHigh: 右印, yLow: 下印, yHigh: 上印, q1: 象一印, q2: 象二印, q3: 象三印, q4: 象四印, points: [{ label: 座印, x: 0.5, y: 0.5 }] }
gantt: { tasks: [{ name: 作業印, section: 工程印, start: 0, end: 4 }] }
xychart: { xlabel: 横軸印, ylabel: 縦軸印, categories: [月印], series: [{ kind: bar, name: 系列印, values: [3] }, { kind: line, name: 列二印, values: [2] }] }
scatter: { xlabel: 散横印, ylabel: 散縦印, sizeLabel: 泡印, series: [{ name: 群一印, points: [{ label: 散点印, x: 1, y: 2, size: 3 }] }, { name: 群二印, points: [{ x: 2, y: 3, size: 3 }] }] }
radar: { axes: [輻印, 二, 三], series: [{ name: 多角印, values: [1, 2, 3] }, { name: 多二印, values: [3, 2, 1] }] }
kpi: { cards: [{ value: 値印, label: 札印, delta: 差印 }] }`;

describe("#1118 every text of a figure is drawn or reported", () => {
  it.each([...VALID_TYPES])("%s", async (type) => {
    const tpl = await load(PITCH);
    const md = `# 確認\n\n${fence(everything(type))}`;
    const { all } = await slideTexts(tpl, md);
    const messages = byImportance(diagnoseDeck(parseMd(md), buildCatalog(tpl), tpl.layouts)).map((i) => i.message).join("\n");
    // The message names the first three of a field and counts the rest.
    const counted = [...messages.matchAll(/ほか (\d+) 件/g)].reduce((n, m) => n + Number(m[1]), 0);
    const silent = MARKS.filter((m) => !all.includes(m) && !messages.includes(m));
    expect(silent.length, silent.join(" ")).toBe(counted);
    // … and nothing that is drawn is called lost.
    const reported = lost(tpl, md).join("");
    expect(MARKS.filter((m) => all.includes(m) && reported.includes(`「${m}」`))).toEqual([]);
  });
});

describe("#1118 the titles of two figures on one slide", () => {
  it.each(FILES)("both are drawn over their pies: %s", async (file) => {
    const tpl = await load(file);
    const md = two(pie("2024年度"), pie("2025年度"));
    for (const charts of [undefined, "native"] as const) {
      const { slide } = await slideTexts(tpl, md, charts);
      expect(["2024年度", "2025年度"].filter((t) => slide.includes(t))).toEqual(["2024年度", "2025年度"]);
    }
    expect(lost(tpl, md)).toEqual([]);

    const deck = parseMd(md);
    const layout = tpl.layouts.find((l) => l.name === autoSelectLayout(deck.slides[0], 0, 1, buildCatalog(tpl)))!;
    const regions = figureRegions(deck.slides[0], layout.placeholders);
    for (const r of regions) {
      const { box } = r.title!;
      const region = figureDrawRegion(r)!;
      const own = layout.placeholders.find((p) => p.idx === r.ph!.idx)!.style;
      expect(box.y).toBeCloseTo(own.y, 5); // the heading and its figure share the box the layout gives
      expect(box.y + box.h).toBeLessThanOrEqual(region.y);
      expect(region.y + region.h).toBeCloseTo(own.y + own.h, 5);
    }
    const html = renderToStaticMarkup(
      <SlideCard slide={deck.slides[0]} slideIndex={0} totalSlides={1} layout={layout} masterBgColor={tpl.masterBgColor}
        masterDecorations={tpl.masterDecorations} themeColors={tpl.themeColors} themeFonts={tpl.themeFonts} scale={96} exportMode />,
    );
    const layer = html.slice(html.indexOf("data-figure-titles"));
    expect(html).toContain("data-figure-titles");
    expect(layer).toContain("2024年度");
    expect(layer).toContain("2025年度");
  });

  it("a figure beside a titled one stays level with it, and a long title takes more lines instead of being cut", async () => {
    const tpl = await load(PITCH);
    const long = "国内の販売店と海外の代理店を合わせた2024年度の売上の内訳（単位は億円、社内取引を除く）";
    const deck = parseMd(two(pie(long), pie("")));
    const layout = tpl.layouts.find((l) => l.name === autoSelectLayout(deck.slides[0], 0, 1, buildCatalog(tpl)))!;
    const [a, b] = figureRegions(deck.slides[0], layout.placeholders);
    expect(a.title!.lines.length).toBeGreaterThan(1);
    expect(a.title!.lines.join("")).toBe(long);
    expect(b.title).toBeUndefined();
    expect(b.ph!.style.y).toBeCloseTo(a.ph!.style.y, 5);
  });

  it("a Mermaid pie's title is drawn too, and a type that writes its own title leaves it to the heading", async () => {
    const tpl = await load(PITCH);
    const mermaid = "```mermaid\npie title 2024年度\n  \"国内\" : 60\n  \"海外\" : 40\n```\n";
    const radar = "type: radar\ntitle: 技術力\nnodes: []\nradar:\n  axes: [a, b, c]\n  series:\n    - { values: [1, 2, 3] }";
    const md = `# 比較\n\n<!-- col -->\n${mermaid}\n<!-- col -->\n${fence(radar)}`;
    const deck = parseMd(md);
    const layout = tpl.layouts.find((l) => l.name === autoSelectLayout(deck.slides[0], 0, 1, buildCatalog(tpl)))!;
    expect(figureRegions(deck.slides[0], layout.placeholders).map((r) => r.title?.lines)).toEqual([["2024年度"], ["技術力"]]);
    const shapes = await slideTexts(tpl, md);
    expect(shapes.slide.split("2024年度").length - 1).toBe(1);
    expect(shapes.slide.split("技術力").length - 1).toBe(1);
    const native = await slideTexts(tpl, md, "native");
    expect(native.slide.split("技術力").length - 1).toBe(1);
    expect(native.zip.file("ppt/charts/chart2.xml") && await native.zip.file("ppt/charts/chart2.xml")!.async("string")).not.toContain("技術力");
  });

  it("a lone pie says what it counts, as the other charts do, unless the slide's title says it", async () => {
    const tpl = await load(PITCH);
    const md = (head: string) => `# ${head}\n\n- 本文\n\n${fence(pie("売上の内訳（%）"))}`;
    for (const charts of [undefined, "native"] as const) {
      const { slide, all } = await slideTexts(tpl, md("国内が 6 割"), charts);
      expect(slide.split("売上の内訳（%）").length - 1).toBe(1);
      expect(all.split("売上の内訳（%）").length - 1).toBe(charts ? 2 : 1); // the native chart's workbook names its column with it too
    }
    expect(lost(tpl, md("国内が 6 割"))).toEqual([]);
    expect((await slideTexts(tpl, md("2024 年度の売上の内訳（%）"))).all.split("売上の内訳（%）").length - 1).toBe(1);
  });

  it("without a title in the source nothing moves", async () => {
    const tpl = await load(PITCH);
    const deck = parseMd(two(pie(""), pie("")));
    const layout = tpl.layouts.find((l) => l.name === autoSelectLayout(deck.slides[0], 0, 1, buildCatalog(tpl)))!;
    for (const r of figureRegions(deck.slides[0], layout.placeholders)) {
      expect(r.title).toBeUndefined();
      expect(r.ph).toBe(layout.placeholders.find((p) => p.idx === r.ph!.idx));
    }
  });
});

describe("#1118 what the review says", () => {
  it("a lone figure's title is reported unless the slide says it", async () => {
    const tpl = await load(PITCH);
    const steps = "type: flowchart\ntitle: 2024年度\nnodes:\n  - { id: a, label: 受注 }\n  - { id: b, label: 出荷 }\nedges:\n  - { from: a, to: b }";
    const [message] = lost(tpl, `# 売上\n\n${fence(steps)}`);
    expect(message).toContain("title「2024年度」");
    expect(lost(tpl, `# 2024年度の売上\n\n${fence(steps)}`)).toEqual([]);
  });

  it("a title inside a layout block is reported unless a card says it", async () => {
    const tpl = await load(PITCH);
    const block = (head: string) => `# 売上\n\n\`\`\`layout\n<div style="display:flex">\n<div><h3>${head}</h3><diagram>\n${pie("2024年度")}\n</diagram></div>\n</div>\n\`\`\`\n`;
    expect(lost(tpl, block("内訳"))).toHaveLength(1);
    expect(lost(tpl, block("2024年度"))).toEqual([]);
  });

  it("an only series' name and the dots of a state diagram are no loss", async () => {
    const tpl = await load(PITCH);
    expect(lost(tpl, `# 売上\n\n${fence("type: xychart\nnodes: []\nxychart:\n  categories: [4月]\n  series:\n    - { kind: bar, name: 売上高, values: [1] }")}`)).toEqual([]);
    expect(lost(tpl, "# 状態\n\n```mermaid\nstateDiagram-v2\n  [*] --> 受付\n  受付 --> [*]\n```\n")).toEqual([]);
  });

  it("comes before the hints that lose nothing", () => {
    const tpl = [{ id: "key-value-table" as const }, { id: "figure-text-lost" as const }];
    expect(byImportance(tpl)[0].id).toBe("figure-text-lost");
  });
});
