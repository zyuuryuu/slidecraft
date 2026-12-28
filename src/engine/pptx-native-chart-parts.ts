/**
 * pptx-native-chart-parts.ts — ネイティブ chart（#554 段 1）を PptxGenJS で作り、テンプレート由来の
 * デッキへ移植できるパーツに分ける。
 *
 * デッキ書き出し（placeholder-filler.generatePptx）は PptxGenJS の slide に直接描かず、scratch の
 * PptxGenJS 出力から XML を抜いてテンプレートの slide に組み込む（図形の図と同じ方式＝pptx-writer の
 * paintToShapeXml）。chart は slide XML の graphicFrame だけでなく chart パート・その rels・埋め込み
 * ワークブック（「データの編集」で開く .xlsx）を伴うので、それらをまとめて取り出し、デッキ内で一意な
 * 番号に付け替えて書き込む。
 *
 * Pure logic (R2): no DOM / Tauri（PptxGenJS / JSZip は pptx-writer と同じくエンジン内で使う）。
 */

import PptxGenJS from "pptxgenjs";
import JSZip from "jszip";
import { SLIDE_W, SLIDE_H } from "./layout-engine";
import { MIN_TEXT_PT, type Box, type FigureBox } from "./draw-target";
import type { ThemeConfig } from "./theme";
import { parseDiagramYaml } from "./diagram-node-shrink";
import { chartSpecToNativeChart, nativeChartRect, type NativeChart } from "./pptx-native-chart";
import { AXIS_PT, VALUE_PT } from "./pptx-native-chart-base";
import { formatSeries, firstCategoryOnTop, levelCategoryNames } from "./pptx-native-series";
import { addSecondAxis, crossOnCategories, placeAxisNames, styleAxes } from "./pptx-native-second-axis";
import { UserShapesTarget } from "./pptx-native-user-shapes";
import { paintOverlay } from "./xychart-marks-paint";
import { officeChartParts } from "./pptx-native-office";
import type { DiagramFonts } from "./diagram-fonts";
import { withLanguages } from "./text-lang";
import { ooxmlBytes } from "./ooxml-zip";

/** slide rels 上の chart の関係 ID（画像 rId2/3・notes rId4・リンク rId5〜 と衝突しない名前）。1 枚目の chart は
 *  これ、#392 段 2 で同じスライドに 2 つ目以降があれば rIdChart2, rIdChart3 …（placeholder-filler が付け替える）。 */
export const CHART_REL_ID = "rIdChart";

const CHART_REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart";
const CHART_CT = "application/vnd.openxmlformats-officedocument.drawingml.chart+xml";
export const XLSX_CT = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export interface NativeChartParts {
  /** `<p:graphicFrame>`（r:id は CHART_REL_ID）と、ドーナツ中央の文字の `<p:sp>`。shape id は呼び出し側で renumberShapeIds する。 */
  frameXml: string;
  chartXml: string;
  /** chart → 埋め込みワークブックの rels（Target は WORKBOOK_TOKEN を含む — writeNativeChart が置換）。 */
  chartRelsXml: string;
  workbook: Uint8Array;
  /** #1126: グラフの中の図形（chart の rels の DRAWING_REL_ID が指すパート）。 */
  drawingXml?: string;
}

const DRAWING_REL_ID = "rIdDrawing";
const DRAWING_REL_TYPE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/chartUserShapes";
const DRAWING_CT = "application/vnd.openxmlformats-officedocument.drawingml.chartshapes+xml";

/** #1126: what the marks of a chart need in its XML: the second axes, the axis names, and the shapes inside it. */
function withMarks(xml: string, nc: NativeChart, scale: number, look: { font: string; color: string }): { chartXml: string; drawingXml?: string } {
  let chartXml = nc.secondAxis ? addSecondAxis(xml, nc.secondAxis) : nc.axisLooks ? styleAxes(xml, nc.axisLooks) : xml;
  if (nc.drawing) chartXml = placeAxisNames(chartXml, nc.categoryName, { pt: drawnPt(AXIS_PT, scale), ...look });
  if (nc.secondAxis || nc.edgeToEdge) chartXml = chartXml.replace(/<c:majorTickMark val="out"\s*\/>/g, '<c:majorTickMark val="none"/>'); // the painter has none, and a part of an axis would keep ticks without numbers
  if (nc.edgeToEdge) chartXml = crossOnCategories(chartXml);
  if (!nc.drawing) return { chartXml };
  const target = new UserShapesTarget(nc.drawing.frame, scale, { line: "線", shape: "注釈", text: "文字" });
  for (const n of nc.drawing.names) target.text([{ text: n.text, fontSize: AXIS_PT, fontFace: look.font, color: look.color, bold: false }], n.box, { align: n.align, valign: "middle" });
  paintOverlay(target, nc.drawing.marks, nc.drawing.theme);
  const drawingXml = target.xml();
  return drawingXml ? { chartXml: chartXml.replace("</c:chartSpace>", `<c:userShapes r:id="${DRAWING_REL_ID}"/></c:chartSpace>`), drawingXml } : { chartXml };
}

const WORKBOOK_TOKEN = "__SC_WORKBOOK__";
const DRAWING_TOKEN = "__SC_DRAWING__";

/** #923: データラベルの文字色を点（扇）ごとに書き換える。PptxGenJS は全ラベル 1 色しか受け取らないが、XML には
 *  扇ごとの `<c:dLbl>` を出すので、その文字色だけを `<c:idx>` に対応する色へ替える。 */
function paintPointLabels(chartXml: string, colors: readonly string[], moves: NonNullable<NativeChart["pointLabelMoves"]> = []): string {
  let painted = 0;
  const xml = chartXml.replace(/<c:dLbl>[\s\S]*?<\/c:dLbl>/g, (label) => {
    const idx = Number(label.match(/<c:idx val="(\d+)"/)?.[1]);
    const color = colors[idx];
    const move = moves[idx];
    const placed = move ? label.replace(/<c:idx val="\d+"\/>/, `$&<c:layout><c:manualLayout><c:x val="${move.x.toFixed(4)}"/><c:y val="${move.y.toFixed(4)}"/></c:manualLayout></c:layout>`) : label;
    return color ? placed.replace(/(<a:solidFill><a:srgbClr val=")[0-9A-Fa-f]{6}(?=")/, (_, head: string) => (painted++, head + color)) : placed;
  });
  if (painted !== colors.length) throw new Error(`native chart: coloured ${painted} of ${colors.length} data labels`);
  return xml;
}

/** #942: PptxGenJS 4.0.1 の棒・折れ線・面・レーダーの XML を Open XML の規格（dml-chart.xsd）どおりに直す。
 *  - 軸の参照 `c:axId` は 2 個まで。3 個目は、存在しない系列軸（3D 棒用）を指しているので外す。
 *  - 折れ線は（面も）`c:grouping` が必須。無いので、積み上げなし（standard＝今の描かれ方）を足す。
 *  - 折れ線・面・レーダーの系列に `c:invertIfNegative`（棒専用）は置けない。`c:marker` は `c:dLbls` より前。
 *  円は規格どおりなので触らない。文字列はエスケープ済みなので、タグの一致が本文に当たることはない。 */
function conformToSchema(chartXml: string, percentArea = false): string {
  // 散布図・バブルの横軸は値軸なのに、項目軸の設定（auto / lblAlgn / noMultiLvlLbl）が付く。crossBetween に替える
  const valueAxes = chartXml.replace(/<c:auto val="1"\/>\s*<c:lblAlgn val="ctr"\/>\s*<c:noMultiLvlLbl val="\d"\/>(\s*(?:<c:majorUnit val="[^"]*"\/>)?\s*<\/c:valAx>)/g, '<c:crossBetween val="midCat"/>$1');
  return dropBlankPoints(valueAxes).replace(/<c:(bar|line|area|radar)Chart>[\s\S]*?<\/c:\1Chart>/g, (group, kind: string) => {
    const twoAxes = group.replace(/((?:<c:axId val="\d+"\/>\s*){2})(?:<c:axId val="\d+"\/>\s*)+(?=<\/c:)/, "$1");
    if (kind === "bar") return twoAxes;
    if (kind === "area") {
      const plain = twoAxes.replace(/\s*<c:invertIfNegative val="\d"\/>/g, "");
      const grouping = `<c:grouping val="${percentArea ? "percentStacked" : "standard"}"/>`;
      return /<c:grouping /.test(plain) ? plain.replace(/<c:grouping val="\w+"\/>/, percentArea ? grouping : "$&") : plain.replace("<c:areaChart>", `<c:areaChart>${grouping}`);
    }
    const series = twoAxes.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, (ser) =>
      ser
        .replace(/\s*<c:invertIfNegative val="\d"\/>/g, "")
        .replace(/(<c:dLbls>[\s\S]*?<\/c:dLbls>)(\s*)(<c:marker>[\s\S]*?<\/c:marker>)/, "$3$2$1"));
    return kind === "line" && !series.includes("<c:grouping ") ? series.replace("<c:lineChart>", '<c:lineChart><c:grouping val="standard"/>') : series;
  });
}

/** #1062: PptxGenJS writes the rows of other series as empty numbers; a reader may take those for 0, so they go. */
const dropBlankPoints = (xml: string) => xml.replace(/<c:pt idx="\d+">\s*<c:v>\s*<\/c:v>\s*<\/c:pt>/g, "");
async function dropBlankCells(book: Uint8Array): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(book);
  const path = "xl/worksheets/sheet1.xml";
  const sheet = await zip.file(path)!.async("string");
  zip.file(path, sheet.replace(/<c r="[A-Z]+\d+"><v><\/v><\/c>/g, ""));
  return ooxmlBytes(zip, "STORE");
}

/** A size (pt) as it is drawn: half points, as PowerPoint's own size box offers. */
const drawnPt = (pt: number, scale: number) => Math.max(MIN_TEXT_PT, Math.round(pt * scale * 2) / 2);

/** Every text size of a chart × the scale its frame was fitted by, as the painter's text (#1097). A size left out
 *  would come from the application instead: 18pt in PowerPoint, 10pt in LibreOffice. */
function scaleFonts(options: PptxGenJS.IChartOpts, scale: number): PptxGenJS.IChartOpts {
  return Object.fromEntries(Object.entries(options).map(([k, v]) => [k, k.endsWith("FontSize") && typeof v === "number" ? drawnPt(v, scale) : v]));
}

/** #1097: PptxGenJS writes 18pt black Arial as a pie's label for all slices, below the labels of each slice. A slice the
 *  reader adds takes that one, so it gets the look of the others. */
function pieDefaultLabel(chartXml: string): string {
  const own = chartXml.match(/<c:dLbl>[\s\S]*?(<a:defRPr [\s\S]*?<\/a:defRPr>)/)?.[1];
  return own ? chartXml.replace(/<a:defRPr sz="1800"[^>]*>(?:(?!<\/a:defRPr>)[\s\S])*?<a:latin typeface="Arial"\/>\s*<\/a:defRPr>/, () => own) : chartXml;
}

/** The chart's own default text, for what the reader adds later (labels, a legend, a data table). */
function defaultText(chartXml: string, pt: number, look?: { font: string; color: string }): string {
  const run = look ? `<a:solidFill><a:srgbClr val="${look.color}"/></a:solidFill><a:latin typeface="${look.font}"/><a:ea typeface="${look.font}"/>` : "";
  return chartXml.replace(/<c:externalData /, `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${Math.round(pt * 100)}">${run}</a:defRPr></a:pPr><a:endParaRPr lang="ja-JP"/></a:p></c:txPr>$&`);
}

/** NativeChart を矩形（inch）に置いた scratch PptxGenJS を書き出し、chart 1 個分のパーツを取り出す。 */
export async function buildNativeChartParts(nc: NativeChart, rect: Box, scale = 1): Promise<NativeChartParts> {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "WIDE", width: SLIDE_W, height: SLIDE_H });
  pptx.layout = "WIDE";
  const slide = pptx.addSlide();
  // PptxGenJS mutates what it is given (labels → string[][], _dataIndex, option defaults) — hand it copies so
  // the NativeChart stays as the mapper produced it.
  const nc2 = structuredClone(nc);
  const opts = { ...scaleFonts(nc2.options, scale), x: rect.x, y: rect.y, w: rect.w, h: rect.h };
  // Multi-type (combo) charts take `addChart(types, options)` — PptxGenJS reads the 2nd argument as the
  // options there (`tmpOpt = data || opt`), so passing a data array would swallow the options.
  if (nc2.parts) slide.addChart(nc2.parts as PptxGenJS.IChartMulti[], opts as unknown as unknown[]);
  else slide.addChart(nc2.type as PptxGenJS.CHART_NAME, nc2.data, opts);
  if (nc.overlay) {
    const { box, lines, color, fonts } = nc.overlay;
    slide.addText(lines.map((l, i) => ({ text: l.text, options: { fontSize: drawnPt(l.pt, scale), fontFace: fonts[i ? 1 : 0], bold: i === 0, color, breakLine: i < lines.length - 1 } })),
      { x: rect.x + box.x * rect.w, y: rect.y + box.y * rect.h, w: box.w * rect.w, h: box.h * rect.h, align: "center", valign: "middle", margin: 0, isTextBox: true });
  }
  const zip = await JSZip.loadAsync((await pptx.write({ outputType: "uint8array" })) as Uint8Array);
  const read = (p: string) => {
    const f = zip.file(p);
    if (!f) throw new Error(`native chart: PptxGenJS output lacks ${p}`);
    return f;
  };
  const slideXml = await read("ppt/slides/slide1.xml").async("string");
  const frame = slideXml.match(/<p:graphicFrame>[\s\S]*?<\/p:graphicFrame>/)?.[0];
  const rid = frame?.match(/<c:chart\b[^>]*\br:id="([^"]+)"/)?.[1];
  if (!frame || !rid) throw new Error("native chart: no chart graphicFrame in PptxGenJS output");
  // PptxGenJS numbers charts with a MODULE-global counter (chart1, chart2… across instances) — follow the
  // slide's rel to the chart part rather than assuming chart1.
  const slideRels = await read("ppt/slides/_rels/slide1.xml.rels").async("string");
  const chartPath = slideRels.match(new RegExp(`Id="${rid}"[^>]*Target="/?(?:\\.\\./)?(?:ppt/)?(charts/chart\\d+\\.xml)"`))?.[1];
  if (!chartPath) throw new Error("native chart: slide rels lack the chart part");
  const rels = await read(`ppt/charts/_rels/${chartPath.slice("charts/".length)}.rels`).async("string");
  const overlay = slideXml.match(/<p:sp>[\s\S]*?<\/p:sp>/)?.[0] ?? "";
  const wb = rels.match(/Target="\.\.\/embeddings\/([^"]+)"/)?.[1];
  if (!wb) throw new Error("native chart: chart rels lack the embedded workbook");
  const conformed = conformToSchema(await read(`ppt/${chartPath}`).async("string"), nc.percentArea);
  const formatted = nc.series ? formatSeries(conformed, nc.series, drawnPt(VALUE_PT, scale), scale) : conformed;
  const { legendFontFace, catAxisLabelFontFace, legendColor, catAxisLabelColor } = nc.options;
  const [font, color] = [catAxisLabelFontFace ?? legendFontFace, catAxisLabelColor ?? legendColor];
  const level = nc.levelNames ? levelCategoryNames(formatted, nc.levelNames) : formatted;
  const plain = defaultText(nc.firstOnTop ? firstCategoryOnTop(level) : level, drawnPt(AXIS_PT, scale), font && color ? { font, color } : undefined);
  const { chartXml, drawingXml } = withMarks(plain, nc, scale, { font: font ?? "", color: color ?? "000000" });
  const book = await read(`ppt/embeddings/${wb}`).async("uint8array");
  return {
    frameXml: frame.replace(`r:id="${rid}"`, `r:id="${CHART_REL_ID}"`) + withLanguages(overlay),
    chartXml: pieDefaultLabel(nc.pointLabelColors ? paintPointLabels(chartXml, nc.pointLabelColors, nc.pointLabelMoves) : chartXml),
    chartRelsXml: rels.replace(`../embeddings/${wb}`, `../embeddings/${WORKBOOK_TOKEN}`)
      .replace("</Relationships>", drawingXml ? `<Relationship Id="${DRAWING_REL_ID}" Type="${DRAWING_REL_TYPE}" Target="../drawings/${DRAWING_TOKEN}"/>$&` : "$&"),
    ...(drawingXml ? { drawingXml } : {}),
    workbook: nc.data.some((d) => d.values.includes(null)) ? await dropBlankCells(book) : await ooxmlBytes(await JSZip.loadAsync(book), "STORE"),
  };
}

/** 埋め込み図の YAML → ネイティブ chart のパーツ。段 1 の対象外・データ無し・不正 YAML は null
 *  （呼び出し側は従来の図形描画へフォールバックする — 不正 YAML はそちらが従来どおりエラーにする）。 */
export async function nativeChartPartsForYaml(yaml: string, theme: ThemeConfig, region?: FigureBox, fonts?: DiagramFonts): Promise<NativeChartParts | null> {
  const written = parseDiagramYaml(yaml);
  if (!written) return null;
  // #1118: the slide writes the title over the chart. A pie never draws its own; it names the workbook's column with it.
  const spec = region?.headed && written.type !== "pie" ? { ...written, title: undefined } : written;
  const nc = chartSpecToNativeChart(spec, theme, region);
  const rect = nativeChartRect(spec, region);
  return nc && rect ? officeChartParts(await buildNativeChartParts(nc, rect, rect.scale), fonts) : null;
}

/** デッキ内の chart 番号の起点: テンプレートが既に持つ chart / 埋め込みワークブックの最大番号（無ければ 0）。 */
export function maxChartNumber(zip: JSZip): number {
  let max = 0;
  for (const p of Object.keys(zip.files)) {
    const m = p.match(/^ppt\/charts\/chart(\d+)\.xml$/) ?? p.match(/^ppt\/embeddings\/Microsoft_Excel_Worksheet(\d+)\.xlsx$/);
    if (m) max = Math.max(max, parseInt(m[1]));
  }
  return max;
}

/** パーツを chart{n} としてデッキへ書き込む。返り値は slide rels に足す Relationship と
 *  [Content_Types] に足す Override（xlsx の Default は呼び出し側が XLSX_CT で宣言する）。 */
export function writeNativeChart(zip: JSZip, parts: NativeChartParts, n: number, relId = CHART_REL_ID): { slideRel: string; ctOverride: string } {
  const wb = `Microsoft_Excel_Worksheet${n}.xlsx`;
  zip.file(`ppt/charts/chart${n}.xml`, parts.chartXml);
  zip.file(`ppt/charts/_rels/chart${n}.xml.rels`, parts.chartRelsXml.replace(WORKBOOK_TOKEN, wb).replace(DRAWING_TOKEN, `chartDrawing${n}.xml`));
  if (parts.drawingXml) zip.file(`ppt/drawings/chartDrawing${n}.xml`, parts.drawingXml);
  zip.file(`ppt/embeddings/${wb}`, parts.workbook);
  return {
    slideRel: `<Relationship Id="${relId}" Type="${CHART_REL_TYPE}" Target="../charts/chart${n}.xml"/>`,
    ctOverride: `<Override PartName="/ppt/charts/chart${n}.xml" ContentType="${CHART_CT}"/>`
      + (parts.drawingXml ? `<Override PartName="/ppt/drawings/chartDrawing${n}.xml" ContentType="${DRAWING_CT}"/>` : ""),
  };
}
