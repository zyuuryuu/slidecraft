/**
 * office-rules.test.ts — PowerPoint が無視する書き方・LibreOffice と読み方の違う書き方が、書き出しに入らないことを
 * 見張る。全部の内蔵テンプレートで、文字・リンク・表・画像・ノート・全種類の図とグラフを書き出して検査する。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import * as S from "../src/mcp/session";
import { parseMd } from "../src/engine/md-parser";
import { generatePptx } from "../src/engine/placeholder-filler";
import { loadTemplate } from "../src/engine/template-loader";
import { officeChartXml } from "../src/engine/pptx-native-office";
import { withoutCharset } from "../src/engine/diagram-fonts";
import { DIAGRAM_TYPES_WITH_NUMBERS } from "./helpers/chart-samples-1068";
import { chartViolations, notesMasterViolations, officeViolations, slideViolations, textViolations } from "./helpers/office-rules";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const SVG = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 20"><rect width="40" height="20" fill="#08c"/></svg>')}`;
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const WEBP = "data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==";

const chart = (yaml: string, i: number) => `# グラフ ${i + 1}\n\n\`\`\`diagram\n${yaml}\n\`\`\``;
const xy = (extra: string, series: string) => `type: xychart\ntitle: 推移\nnodes: []\nxychart:\n${extra}  categories: [4月, 5月]\n  series:\n${series}`;
const CHARTS = [
  ...Object.values(DIAGRAM_TYPES_WITH_NUMBERS),
  "type: pie\nnodes:\n  - { id: a, label: 自社, value: 60 }\n  - { id: b, label: 他社, value: 40 }",
  "type: pie\nnodes:\n  - { id: a, label: 自社, value: 0.6 }\n  - { id: b, label: 他社, value: 0.4 }",
  "type: pie\npie: { hole: true, center: 100億 }\nnodes:\n  - { id: a, label: 自社, value: 60 }\n  - { id: b, label: 他社, value: 40 }",
  xy("", "    - { name: 国内, kind: bar, values: [12, 14] }\n    - { name: 海外, kind: line, values: [5, 6] }"),
  xy("  stack: true\n", "    - { name: 国内, kind: bar, values: [12, 14] }\n    - { name: 海外, kind: bar, values: [5, 6] }"),
  xy("", "    - { name: 国内, kind: area, values: [12, 14] }"),
];
const DECK = [
  "# 表紙\n\n副題",
  "# 箱の名前が 2 行になる流れ図\n\n- 左の文\n- 次の文\n\n```mermaid\nflowchart TD\n  A[申請] --> B{金額は 10 万円以上か}\n  B -->|はい| C[部長の承認]\n  B -->|いいえ| D[課長の承認]\n  C --> E[経理]\n  D --> E\n```",
  "# 文字とリンク\n\n本文の [会社](https://example.com) です\n\n- 項目\n  - 入れ子の **強調**",
  "# 表\n\n| 項目 | [出典](https://example.com) | 値 |\n|---|---|---:|\n| 売上 | 国内 | 12 |\n| ^^ | 海外 | 13 |\n\nSource: 社内の資料",
  `# 画像\n\n![写真の説明](${PNG})`,
  "# 効果\n\n<!-- kpi -->\n### 作業\n420時間\n\n<!-- kpi -->\n### 部署\n12部署",
  "# 前後\n\n<!-- before -->\n### これまで\n- 手作業\n\n<!-- after -->\n### これから\n- 自動",
  "# 話す内容\n\n- 要点\n\n<!-- note -->\nノートの文 [資料](https://example.com)\n- 箇条書き\n  - 入れ子",
  ...CHARTS.map(chart),
].join("\n\n---\n\n");

const unzip = async (bytes: Uint8Array) => { const zip = await JSZip.loadAsync(bytes); return { zip, text: (p: string) => zip.file(p)!.async("string") }; };

describe.each(FILES)("%s", (file) => {
  it.each(["shapes", "native"] as const)("PowerPoint が読まない書き方が無い（グラフ: %s）", async (charts) => {
    const s = S.createSession(null);
    await S.newProject(s, new Uint8Array(readFileSync(resolve(DIR, file))), DECK);
    const r = await S.exportPptxBytes(s, "reject", charts);
    if (charts === "native") expect(r.charts!.native).toBeGreaterThanOrEqual(8); // 検査の対象が本当に出ている
    expect(await officeViolations(r.bytes)).toEqual([]);
  });
});

describe("SVG と WebP の画像", () => {
  const exported = async (src: string, imageToPng?: (s: string) => Promise<Uint8Array>) => {
    const tpl = await loadTemplate(new Uint8Array(readFileSync(resolve(DIR, FILES[0]))));
    const bytes = await generatePptx(parseMd(`# 画像\n\n![図](${src})`), tpl, undefined, { imageToPng });
    const { zip, text } = await unzip(bytes);
    return { bytes, media: Object.keys(zip.files).filter((n) => /^ppt\/media\/image1/.test(n)).sort(), zip, slide: await text("ppt/slides/slide1.xml"), types: await text("[Content_Types].xml") };
  };
  const drawn = new Uint8Array([1, 2, 3]);

  it("SVG は変換した PNG を r:embed に、SVG 本体を拡張に置く（PowerPoint が自分で書く形）", async () => {
    const r = await exported(SVG, async () => drawn);
    expect(r.media).toEqual(["ppt/media/image1.png", "ppt/media/image1.svg"]);
    expect(await r.zip.file("ppt/media/image1.png")!.async("uint8array")).toEqual(drawn);
    expect(r.slide).toMatch(/<a:blip r:embed="rId2"><a:extLst><a:ext uri="\{96DAC541-[^"]+"><asvg:svgBlip [^>]*r:embed="rId2Svg"\/>/);
    expect(r.types).toContain('Extension="svg" ContentType="image/svg+xml"');
    expect(await officeViolations(r.bytes)).toEqual([]);
  });

  it("変換できない環境でも、SVG を r:embed に直接置かない", async () => {
    for (const toPng of [undefined, async () => { throw new Error("x"); }]) {
      const r = await exported(SVG, toPng);
      expect(r.media).toEqual(["ppt/media/image1.png", "ppt/media/image1.svg"]);
      expect(await officeViolations(r.bytes)).toEqual([]);
    }
  });

  it("MCP の書き出しは、PNG を添えられなかった SVG のスライドを知らせる", async () => {
    const s = S.createSession(null);
    await S.newProject(s, new Uint8Array(readFileSync(resolve(DIR, FILES[0]))), `# 表紙\n\n---\n\n# 画像\n\n![図](${SVG})`);
    expect((await S.exportPptxBytes(s)).svgOnly).toEqual([1]);
    expect(await S.exportPptxBytes(s, "reject", "native")).toHaveProperty("svgOnly", [1]);
  });

  it("WebP は変換できれば PNG、できなければそのまま。PNG は変換しない", async () => {
    expect((await exported(WEBP, async () => drawn)).media).toEqual(["ppt/media/image1.png"]);
    expect((await exported(WEBP)).media).toEqual(["ppt/media/image1.webp"]);
    const png = await exported(PNG, async () => drawn);
    expect(await png.zip.file("ppt/media/image1.png")!.async("uint8array")).not.toEqual(drawn);
  });
});

describe("ノート", () => {
  const notes = async (md: string) => {
    const tpl = await loadTemplate(new Uint8Array(readFileSync(resolve(DIR, FILES[0]))));
    return (await unzip(await generatePptx(parseMd(`# 題\n\n- 要点\n\n<!-- note -->\n${md}`), tpl))).text;
  };
  it("箇条書きの記号・番号・字下げを自分で書く（マスターの既定には記号が無い）", async () => {
    const xml = await (await notes("文\n- 項目\n  - 入れ子\n1. 番号"))("ppt/notesSlides/notesSlide1.xml");
    expect(xml).toContain('<a:pPr marL="228600" indent="-228600"><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr>');
    expect(xml).toContain('<a:pPr marL="685800" indent="-228600" lvl="1"><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr>');
    expect(xml).toMatch(/<a:pPr marL="228600" indent="-228600"><a:buFontTx\/><a:buAutoNum type="arabicPeriod"\/>/);
  });
  it("暗いテンプレートでも、白い紙に黒い文字で刷れる", async () => {
    const xml = await (await notes("文"))("ppt/notesMasters/notesMaster1.xml");
    expect(xml).toMatch(/<p:bg>.*?FFFFFF.*?<\/p:bg>/);
    expect(xml).toMatch(/<a:lvl1pPr[^>]*><a:defRPr sz="1200"><a:solidFill><a:srgbClr val="000000"/);
  });
});

describe("グラフの XML", () => {
  const pie = (values: number[]) => '<c:roundedCorners val="1"/><c:autoTitleDeleted val="1"/><c:plotArea><c:pieChart><c:ser><c:dLbls>' +
    values.map((_, i) => `<c:dLbl><c:idx val="${i}"/><c:numFmt formatCode="0%" sourceLinked="0"/><c:txPr><a:p><a:pPr><a:defRPr sz="1000" b="1"><a:solidFill/><a:latin typeface="Arial"/></a:defRPr></a:pPr></a:p></c:txPr><c:showVal val="1"/><c:showPercent val="1"/><c:showBubbleSize val="0"/></c:dLbl>`).join("") +
    '<c:numFmt formatCode="0%" sourceLinked="0"/><c:showVal val="0"/><c:showCatName val="1"/><c:showPercent val="1"/><c:showBubbleSize val="0"/></c:dLbls><c:val>' +
    values.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join("") + "</c:val></c:ser></c:pieChart></c:plotArea>";

  it("円の値と割合: 書式がどちらに掛かっても同じ文字になる", () => {
    const xml = officeChartXml(pie([60, 40]));
    expect(new Set(xml.match(/formatCode="[^"]*"/g))).toEqual(new Set(['formatCode="[&lt;1]0%;General"']));
    expect(xml).toMatch(/<\/c:dLbl><c:numFmt[^>]*><c:showVal val="1"\/><c:showCatName val="0"\/>/); // 既定も扇ごとと同じ中身
    expect(xml.match(/<c:separator>\n<\/c:separator>/g)).toHaveLength(3);
  });

  it("円の値は、1,000 以上があれば 3 桁で区切る。固定の文字でも同じ", () => {
    expect(new Set(officeChartXml(pie([5600, 600])).match(/formatCode="[^"]*"/g))).toEqual(new Set(['formatCode="[&lt;1]0%;#,##0"']));
    // LibreOffice writes the value in the format of the data
    expect(officeChartXml(pie([5600, 600]).replace("<c:val>", "<c:val><c:numCache>"))).toContain("<c:val><c:numCache><c:formatCode>#,##0</c:formatCode>");
    expect(officeChartXml(pie([1234.5, 600]))).toContain('formatCode="[&lt;1]0%;#,##0.0"');
    expect([...officeChartXml(pie([5600])).matchAll(/<a:t>([^<]*)/g)].map((m) => m[1])).toEqual(["5,600", "100%"]);
  });

  it("値が 1 未満・扇が 1 つのときは割合と区別できないので、文字を固定で書く", () => {
    expect([...officeChartXml(pie([0.6, 0.2])).matchAll(/<a:t>([^<]*)/g)].map((m) => m[1])).toEqual(["0.6", "75%", "0.2", "25%"]);
    expect([...officeChartXml(pie([60])).matchAll(/<a:t>([^<]*)/g)].map((m) => m[1])).toEqual(["60", "100%"]);
  });
});

describe("検査そのものが違反を見つける", () => {
  it("グラフ", () => {
    const xml = (inner: string, kind = "bar") => `<c:roundedCorners val="0"/><c:autoTitleDeleted val="1"/><c:plotArea><c:${kind}Chart>${inner}</c:${kind}Chart></c:plotArea>`;
    expect(chartViolations(xml(""))).toEqual([]);
    expect(chartViolations(xml("<c:dLbls><c:numFmt/></c:dLbls>"))).toHaveLength(1);
    expect(chartViolations(xml('<c:ser><c:dLbls><c:showLeaderLines val="0"/></c:dLbls></c:ser>'))).toHaveLength(1);
    expect(chartViolations(xml('<c:grouping val="stacked"/><c:ser><c:dLblPos val="outEnd"/></c:ser>'))).toHaveLength(1);
    expect(chartViolations(xml('<c:ser><c:dLblPos val="ctr"/></c:ser>', "area"))).toHaveLength(1);
    expect(chartViolations(xml('<c:ser><c:numFmt formatCode="0%"/><c:showVal val="1"/><c:showPercent val="1"/></c:ser>', "pie"))).toHaveLength(1);
    expect(chartViolations('<c:plotArea><a:latin typeface="Arial"/></c:plotArea>')).toHaveLength(3);
  });
  it("文字・リンク・書体・ノート", () => {
    expect(textViolations('<a:defPPr/><a:hlinkClick r:id="rId5"/><a:ea typeface="Yu Gothic" charset="-122"/>')).toHaveLength(3);
    expect(textViolations(withoutCharset('<a:ea typeface="Yu Gothic" pitchFamily="34" charset="-122"/>'))).toEqual([]);
    expect(slideViolations('<p:sp><a:r><a:rPr lang="ja-JP"/><a:t>あ</a:t></a:r></p:sp>', "")).toHaveLength(1);
    expect(notesMasterViolations("<a:lvl1pPr><a:defRPr sz=\"1200\"/></a:lvl1pPr>")).toHaveLength(9);
  });
  it("枠と表", () => {
    expect(slideViolations('<p:cNvPr id="2"/><p:cNvPr id="2"/><p:ph type="body" idx="1"/><p:ph type="body" idx="1"/>', '<p:ph type="body" idx="2"/>')).toHaveLength(4);
    const tc = (l: string) => `<a:tc><a:tcPr marT="0" marB="0"><a:lnL w="${l}"></a:lnL><a:lnR w="1"></a:lnR></a:tcPr></a:tc>`;
    expect(slideViolations(`<a:tbl><a:gridCol/><a:gridCol/><a:tr h="99999">${tc("1")}${tc("1")}</a:tr></a:tbl>`, "")).toEqual([]);
    expect(slideViolations(`<a:tbl><a:gridCol/><a:tr h="9">${tc("1")}${tc("2")}</a:tr></a:tbl>`, "")).toHaveLength(4);
  });
});
