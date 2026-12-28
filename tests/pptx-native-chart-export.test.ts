/**
 * pptx-native-chart-export.test.ts — #554 段 1: `generatePptx(..., { charts })` のデッキ書き出し。
 *
 * - 既定（オプション無し）と `charts: "shapes"` は **byte-identical**: chart 入りデッキの slide XML /
 *   slide rels / [Content_Types] の sha256 を実装前の main（a6dd400）で採った golden に固定。
 * - `charts: "native"`: pie / xychart / radar が `ppt/charts/chartN.xml`（`<c:chartSpace>`）＋埋め込み
 *   ワークブック（PowerPoint の「データの編集」の元）として出る。対象外の図（flowchart）は従来の図形の
 *   まま（その slide は golden と一致）。件数は report で native / shapes を返す（never-silent）。
 * - native の chart XML は golden（sha256）で固定。PptxGenJS の版上げ等で変わったら中身を見て更新する。
 */
import { describe, it, expect, beforeAll } from "vitest";
import JSZip from "jszip";
import { createHash } from "crypto";
import { autoSelectLayout, findLayout, loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { generatePptx } from "../src/engine/placeholder-filler";
import { EMU_PER_INCH, nativeChartRect } from "../src/engine/pptx-native-chart";
import { pieLabelInk } from "../src/engine/diagram-pie";
import { figureTheme } from "../src/engine/figure-backdrop";
import { midnightExecutive } from "../src/engine/theme";
import { figureDrawRegion } from "../src/engine/figure-draw-region";
import { buildCatalog } from "../src/engine/template-catalog";
import { figureRegions } from "../src/engine/visual-placement";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { chartDeck, templateBytes } from "./native-chart-fixtures";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const text = (zip: JSZip, f: string) => zip.file(f)!.async("string");

// Captured on main a6dd400 BEFORE #554 (the default path must not move by a byte).
// #605 re-pinned slide1-4.xml: the diagram runs' <a:ea> moved from Calibri/Georgia to the template theme's
// Jpan font (ＭＳ Ｐゴシック); every other byte — latin/cs typefaces included — is unchanged (part diff in the PR).
// #917 re-pinned slide1-3.xml: these charts are larger than the body frame and are now fitted into it; only
// positions, sizes, line widths and font sizes moved (part diff in the PR). slide4 did not move.
// #918 re-pinned slide2-3.xml: xychart / radar are laid out in the frame's size instead of scaled down; again only
// numbers moved (same shapes, texts and order). slide1 (pie) and slide4 did not move.
// #923 re-pinned slide1.xml (pie): the three % labels' colour, FFFFFF → 1E293B; nothing else moved.
// #938 re-pinned slide1-4.xml: diagram texts gained zero insets (lIns/tIns/rIns/bIns="0"); with those four
// attributes stripped, every slide hashes to the previous value.
// #945 re-pinned slide2-4.xml: uncoloured figures take the template's colours. slide2-3 (charts): only the grid lines,
// 94A3B8 → 808080. slide4 (flowchart): those lines, the boxes 1E2761 → 4F81BD (accent1) and their text FFFFFF → 000000.
// #960 re-pinned slide1-3.xml (charts): the series colours come from the template (accent1.. = 4F81BD, C0504D, 9BBB59)
// and the pie's % labels take the ink that reads on them; with srgbClr values masked, nothing else moved.
// #1097 re-pinned slide1-4.xml: the charts' texts are a third larger (9 → 12pt) and their plots leave room for it; the
// flowchart's labels rise from 11pt to the size their boxes hold, and its straight lines have a side of exactly 0 EMU.
// slide1-4.xml re-pinned: PptxGenJS's charset / pitchFamily on the typefaces are gone (withoutCharset); nothing else moved.
// #1133 re-pinned slide2.xml: the xychart's xlabel (「四半期」) is drawn, and the plot is one text row lower for it. Without
// that word in the deck, the slide hashes to the previous value.
// #1088 re-pinned slide1-4: the page number box is written; nothing else moved.
// #1120 re-pinned slide1-4: name / descr of the figures and lang / altLang of Japanese runs; nothing else moved.
// Re-pinned slide2 (review in PowerPoint 2021): a wider line in the page's colour under the line that runs over bars; nothing else moved.
// Re-pinned slide1: a lone pie's title (「市場シェア」) is written over it, and the pie is that much smaller; same shapes, texts and sizes otherwise.
// Re-pinned slide1: that title stands over the circle and right above it (its box only); nothing else moved.
const DEFAULT_GOLDEN: Record<string, string> = {
  "[Content_Types].xml": "dfacf6b5137abeab2d9fbb6a8de0f0a1f41f175e38850fa368c76c28d6af571a",
  "ppt/slides/_rels/slide1.xml.rels": "1ed261ceb1ed216d53f68afef2500f7fab7a1fee7038a260a567c2330ae926bb",
  "ppt/slides/_rels/slide2.xml.rels": "1ed261ceb1ed216d53f68afef2500f7fab7a1fee7038a260a567c2330ae926bb",
  "ppt/slides/_rels/slide3.xml.rels": "1ed261ceb1ed216d53f68afef2500f7fab7a1fee7038a260a567c2330ae926bb",
  "ppt/slides/_rels/slide4.xml.rels": "1ed261ceb1ed216d53f68afef2500f7fab7a1fee7038a260a567c2330ae926bb",
  "ppt/slides/slide1.xml": "58314a65b79e7c0caa9662d0d098ef5b54b4f614cb2172e1b13e43004d66352a",
  "ppt/slides/slide2.xml": "60dcfa50c32536685553bfdbfb2020f5b8e8be0658de4b5f216394f89695d21a",
  "ppt/slides/slide3.xml": "ac7b1ea01a0c104d3b9483c8268f7fdb9995c3350c44265c046393fefb362ecc",
  "ppt/slides/slide4.xml": "1a0ba84ededd0fbae9c9f2cbfa098a97c6d1f2237a6bd72d74b0390e86e5e453",
};

// native chart XML golden (pie / combo bar+line / radar) — pinned after a by-hand read of the XML and a
// LibreOffice render of the deck (2026-11-07); deterministic across runs. #566 re-pinned chart1 (pie data labels
// now value + %: showVal 1) and chart3 (radar <c:majorUnit val="1.5"/> = 4 rings, value labels tickLblPos none)
// after a re-read of the XML and a LibreOffice render; chart2 did not move.
// #923 re-pinned chart1: the three slice labels' colour, FFFFFF → 1E293B; nothing else moved.
// #942 re-pinned chart2 and chart3 (Open XML schema): third <c:axId> gone, line <c:grouping val="standard"/> added,
// <c:invertIfNegative> gone from line / radar series, <c:marker> moved before <c:dLbls>. chart1 (pie) did not move.
// #945 re-pinned chart2 and chart3: the grid lines' colour, 94A3B8 → 808080; nothing else moved.
// #960 re-pinned chart1-3: the same series colours and pie label ink as the shapes; nothing else moved.
// #1097 re-pinned chart1-3: every text size is the shapes chart's, and <c:chartSpace> gained the default <c:txPr>;
// chart1 (pie): the label a new slice takes is no longer 18pt black Arial.
// Re-pinned chart1-3 with pptx-native-office.ts (what Office ignores, office-rules.test.ts): Japanese typefaces beside the
// Latin ones, no rounded frame, the group's dLbls reduced to its show flags, and the pie labels' number format / separator.
// Re-pinned chart1 and chart2 (review in PowerPoint 2021): the pie's values add up to 100, so only the % is written; the line
// over bars has a glow and marker edges in the page's colour, and lost PptxGenJS's unused black Arial label settings.
// Re-pinned chart1: the circle has the place it has in the shapes (<c:layout/> → a manual one); nothing else moved.
const NATIVE_CHART_GOLDEN: Record<string, string> = {
  "ppt/charts/chart1.xml": "3709cfaf5c90e4fb7679a6fe7c06b5346ac39f0e221e08b24fea81a99e28e393",
  "ppt/charts/chart2.xml": "fe990f3810b49069a85834cc219ad27c458d6a62bb250409273531e87af59a71",
  "ppt/charts/chart3.xml": "13719163247db4ead2f994084c08a6f8e6dd3fbf769323ac4342eb23fbab49c9",
};

let tpl: TemplateData;
beforeAll(async () => {
  tpl = await loadTemplate(templateBytes());
});

async function exportDeck(opts?: Parameters<typeof generatePptx>[3]) {
  return JSZip.loadAsync(await generatePptx(chartDeck(), tpl, undefined, opts));
}

describe("charts: default / \"shapes\" — byte-identical to pre-#554", () => {
  for (const opts of [undefined, { charts: "shapes" as const }]) {
    it(`${opts ? "explicit shapes" : "no option"}: slide XML / rels / content types == golden, no chart parts`, async () => {
      const zip = await exportDeck(opts);
      for (const [f, h] of Object.entries(DEFAULT_GOLDEN)) expect(sha(await text(zip, f)), f).toBe(h);
      expect(Object.keys(zip.files).filter((f) => /^ppt\/(charts|embeddings)\//.test(f))).toEqual([]);
    });
  }

  it("shapes mode reports every figure as shapes", async () => {
    const seen: string[] = [];
    await exportDeck({ charts: "shapes", onFigure: (k) => seen.push(k) });
    expect(seen).toEqual(["shapes", "shapes", "shapes", "shapes"]);
  });
});

describe("charts: \"native\" — pie / xychart / radar become native chart objects", () => {
  let zip: JSZip;
  const seen: string[] = [];
  beforeAll(async () => {
    zip = await exportDeck({ charts: "native", onFigure: (k) => seen.push(k) });
  });

  it("writes chart1..3.xml (<c:chartSpace>) of the right kinds + one embedded workbook each", async () => {
    const kinds = [["chart1", ["c:pieChart"]], ["chart2", ["c:barChart", "c:lineChart"]], ["chart3", ["c:radarChart"]]] as const;
    for (const [n, tags] of kinds) {
      const xml = await text(zip, `ppt/charts/${n}.xml`);
      expect(xml).toContain("<c:chartSpace");
      for (const t of tags) expect(xml, `${n} ${t}`).toContain(`<${t}>`);
      const rels = await text(zip, `ppt/charts/_rels/${n}.xml.rels`);
      const target = rels.match(/Target="\.\.\/embeddings\/([^"]+\.xlsx)"/)?.[1];
      expect(target, `${n} workbook rel`).toBeDefined();
      expect(zip.file(`ppt/embeddings/${target}`), `${n} workbook part`).not.toBeNull();
    }
    expect(zip.file("ppt/charts/chart4.xml")).toBeNull(); // the flowchart did NOT become a chart
  });

  it("the chart data carries the spec's labels and values (what 'データの編集' opens)", async () => {
    const pie = await text(zip, "ppt/charts/chart1.xml");
    for (const s of ["製品A", "製品B", "その他", "<c:v>42</c:v>", "<c:v>28</c:v>"]) expect(pie).toContain(s);
    expect(pie).not.toContain("ゼロ"); // value 0 slice is dropped — same as the shapes pie
    const xy = await text(zip, "ppt/charts/chart2.xml");
    for (const s of ["売上", "原価", "利益率", "Q4", "<c:v>210</c:v>"]) expect(xy).toContain(s);
    const radar = await text(zip, "ppt/charts/chart3.xml");
    for (const s of ["設計", "文書", "現状", "目標"]) expect(radar).toContain(s);
  });

  it("#923: each pie slice's data label has the ink the shapes pie uses on that slice", async () => {
    const pie = await text(zip, "ppt/charts/chart1.xml");
    const inks = [...pie.matchAll(/<c:dLbl>[\s\S]*?<c:idx val="(\d+)"\/>[\s\S]*?<a:srgbClr val="(\w{6})"\/>[\s\S]*?<\/c:dLbl>/g)].map((m) => [+m[1], m[2]]);
    const series = figureTheme(`#${tpl.masterBgColor}`, tpl.themeColors).figure!.series!;
    expect(inks).toEqual([0, 1, 2].map((i) => [i, pieLabelInk(series[i], midnightExecutive()).slice(1)]));
  });

  it("each chart slide references its chart via a graphicFrame + chart rel; content types declared", async () => {
    const ct = await text(zip, "[Content_Types].xml");
    expect(ct).toContain('<Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/>');
    for (const n of [1, 2, 3]) {
      const slide = await text(zip, `ppt/slides/slide${n}.xml`);
      const rels = await text(zip, `ppt/slides/_rels/slide${n}.xml.rels`);
      const rid = slide.match(/<c:chart r:id="([^"]+)"/)?.[1];
      expect(rid, `slide${n} graphicFrame`).toBeDefined();
      expect(rels).toContain(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart${n}.xml"/>`);
      expect(ct).toContain(`<Override PartName="/ppt/charts/chart${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`);
      // the chart replaced the figure's shapes: no <p:grpSp> figure group left on the slide
      expect(slide).not.toContain("<p:grpSp>");
      // shape ids stay unique on the slide (the frame was renumbered into the slide's id sequence)
      const ids = [...slide.matchAll(/<p:cNvPr\b[^>]*?\bid="(\d+)"/g)].map((m) => m[1]);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it("the frame sits on the shapes figure's rectangle", async () => {
    const slide = await text(zip, "ppt/slides/slide2.xml");
    const m = slide.match(/<p:graphicFrame>[\s\S]*?<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/)!;
    const yaml = chartDeck().slides[1].diagram!.yaml;
    // #917: this chart is wider than the layout's body frame, so both forms are drawn inside the frame.
    const [placed] = figureRegions(chartDeck().slides[1], findLayout(tpl, autoSelectLayout(chartDeck().slides[1], 1, chartDeck().slides.length, buildCatalog(tpl)))!.placeholders);
    const r = nativeChartRect(parseDiagramYaml(yaml)!, figureDrawRegion(placed))!;
    expect([+m[1], +m[2], +m[3], +m[4]]).toEqual([r.x, r.y, r.w, r.h].map((v) => Math.round(v * EMU_PER_INCH)));
  });

  it("non-chart figures fall back to shapes unchanged (slide4 == golden) and are counted", async () => {
    expect(sha(await text(zip, "ppt/slides/slide4.xml"))).toBe(DEFAULT_GOLDEN["ppt/slides/slide4.xml"]);
    expect(seen).toEqual(["native", "native", "native", "shapes"]);
  });

  it("native chart XML == golden", async () => {
    for (const [f, h] of Object.entries(NATIVE_CHART_GOLDEN)) expect(sha(await text(zip, f)), f).toBe(h);
  });
});
