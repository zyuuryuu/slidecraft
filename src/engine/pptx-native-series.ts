/**
 * pptx-native-series.ts — #1062: writes what PptxGenJS cannot say about one series into the chart XML: no fill, the
 * fill of single points, and data labels with their own position, colour and number format per series and point.
 * Element order follows dml-chart.xsd (dPt, dLbls, then cat or xVal). Pure logic (R2).
 */
import { LINE_EDGE_PT } from "./xychart-labels";
import { AXIS_PT, VALUE_PT, type SeriesFormat, type SeriesLabels } from "./pptx-native-chart-base";

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const solid = (rgb: string) => `<a:solidFill><a:srgbClr val="${rgb}"/></a:solidFill>`;

/** The children a single label and a series' labels have in common. */
function labelBody(l: SeriesLabels, pt: number, format: string, color: string, position = l.position, shown = true, named?: SeriesLabels["named"], plate?: string): string {
  const font = attr(l.font);
  return `<c:numFmt formatCode="${attr(format)}" sourceLinked="0"/><c:spPr>${plate ? solid(plate) : "<a:noFill/>"}<a:ln><a:noFill/></a:ln></c:spPr>`
    + `<c:txPr>${plate ? '<a:bodyPr lIns="36576" tIns="0" rIns="36576" bIns="0" anchor="ctr"/>' : "<a:bodyPr/>"}<a:lstStyle/><a:p><a:pPr><a:defRPr sz="${Math.round(pt * 100)}" b="${l.bold || named?.bold ? 1 : 0}">${solid(color)}`
    + `<a:latin typeface="${font}"/><a:ea typeface="${font}"/></a:defRPr></a:pPr><a:endParaRPr lang="ja-JP"/></a:p></c:txPr>`
    + (position ? `<c:dLblPos val="${position}"/>` : "")
    + `<c:showLegendKey val="0"/><c:showVal val="${shown ? 1 : 0}"/><c:showCatName val="0"/><c:showSerName val="${named ? 1 : 0}"/><c:showPercent val="0"/><c:showBubbleSize val="0"/>${named ? "<c:separator> </c:separator>" : ""}`;
}

/** A moved label would otherwise get a line back to its point (LibreOffice draws one by default). */
const NO_LEADER_LINES = '<c:extLst><c:ext uri="{CE6537A1-D6FC-4f65-9D91-7224C49458BB}" xmlns:c15="http://schemas.microsoft.com/office/drawing/2012/chart"><c15:showLeaderLines val="0"/></c:ext></c:extLst>';

function labelsXml(l: SeriesLabels, pt: number): string {
  const shift = (i: number) => (l.shiftX?.[i] || l.shiftY?.[i] ? `<c:layout><c:manualLayout><c:x val="${l.shiftX?.[i] ?? 0}"/><c:y val="${l.shiftY?.[i] ?? 0}"/></c:manualLayout></c:layout>` : "");
  const text = (i: number) => (l.pointTexts?.[i]
    ? `<c:tx><c:rich><a:bodyPr wrap="none"/><a:lstStyle/><a:p><a:r><a:rPr lang="ja-JP" sz="${Math.round(pt * 100)}" b="${l.bold ? 1 : 0}">${solid(l.pointColors?.[i] ?? l.color)}<a:latin typeface="${attr(l.font)}"/><a:ea typeface="${attr(l.font)}"/></a:rPr><a:t>${attr(l.pointTexts[i])}</a:t></a:r></a:p></c:rich></c:tx>`
    : "");
  const own = [...new Set([l.pointFormats, l.pointColors, l.pointPositions, l.shiftX, l.shiftY, l.pointTexts, l.named && { [l.named.point]: 1 }, ...[l.plates?.points, l.only].map((p) => p && Object.fromEntries(p.map((i) => [i, 1])))].flatMap((m) => Object.keys(m ?? {})).map(Number))].sort((a, b) => a - b);
  const points = own.map((i) => `<c:dLbl><c:idx val="${i}"/>${shift(i)}${text(i)}${labelBody(l, l.named?.point === i ? (pt * AXIS_PT) / VALUE_PT : pt, l.pointFormats?.[i] ?? l.format, l.pointColors?.[i] ?? l.color, l.pointPositions?.[i] ?? l.position, true, l.named?.point === i ? l.named : undefined, l.plates?.points.includes(i) ? l.plates.color : undefined)}</c:dLbl>`);
  return `<c:dLbls>${points.join("")}${labelBody(l, pt, l.format, l.color, l.position, !l.pointTexts && !l.only && !l.named?.only)}${l.shiftX || l.shiftY ? NO_LEADER_LINES : ""}</c:dLbls>`;
}

const NO_FILL = "<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>";

/** A bar without a fill whose end is a mark: PowerPoint's error bar, a line as long as the mark is thick and as wide as
 *  the mark is long. (A gradient that fills only the end of the bar comes out blurred.) The legend keeps the series' fill. */
const markXml = (m: NonNullable<SeriesFormat["mark"]>, color: string, scale: number) =>
  `<c:errBars><c:errBarType val="${m.back ? "minus" : "plus"}"/><c:errValType val="fixedVal"/><c:noEndCap val="1"/><c:val val="${m.size}"/>`
  + `<c:spPr><a:ln w="${Math.round(m.widthPt * scale * 12700)}" cap="flat">${solid(color)}<a:round/></a:ln></c:spPr></c:errBars>`;

/** Points without a fill; the series keeps its own, and with it the key in the legend. */
const bodiless = (ser: string) => Array.from({ length: Number(ser.match(/<c:val>[\s\S]*?<c:ptCount val="(\d+)"/)?.[1] ?? 0) }, (_, i) =>
  `<c:dPt><c:idx val="${i}"/><c:invertIfNegative val="0"/><c:bubble3D val="0"/>${NO_FILL}</c:dPt>`).join("");

/** A scatter point's colour is its marker's; every other kind fills the point itself. */
const pointsXml = (colors: Record<number, string>, marker: string | undefined) =>
  Object.entries(colors).map(([i, c]) => (marker
    ? `<c:dPt><c:idx val="${i}"/>${marker.replace(/<a:srgbClr val="\w+"/g, `<a:srgbClr val="${c}"`)}<c:bubble3D val="0"/></c:dPt>`
    : `<c:dPt><c:idx val="${i}"/><c:invertIfNegative val="0"/><c:bubble3D val="0"/><c:spPr>${solid(c)}</c:spPr></c:dPt>`)).join("");

/** A line over bars: PowerPoint's glow in the page's colour, and an edge in it around the points. A second, wider line
 *  under it would be one more series in the reader's data. */
function edged(ser: string, color: string): string {
  const glow = `<a:effectLst><a:glow rad="${Math.round(2 * LINE_EDGE_PT * 12700)}"><a:srgbClr val="${color}"/></a:glow></a:effectLst>`;
  return ser.replace(/<c:marker>[\s\S]*?<\/c:marker>/, (m) => m.replace(/<a:ln [^>]*>\s*<a:solidFill>[\s\S]*?<\/a:solidFill>/, `<a:ln w="12700" cap="flat">${solid(color)}`))
    .replace(/<a:effectLst\/>/, glow);
}

/** Applies each format to the series of that index; a hidden series also leaves the legend. Throws when the XML has
 *  no such series: a chart with a visible base would show wrong amounts. */
export function formatSeries(chartXml: string, formats: Readonly<Record<number, SeriesFormat>>, labelPt = VALUE_PT, scale = 1): string {
  const done = new Set<number>();
  const xml = chartXml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, (ser) => {
    const idx = Number(ser.match(/<c:idx val="(\d+)"/)?.[1]);
    const f = formats[idx];
    const data = ser.match(/<c:(?:cat|xVal)>/)?.[0];
    if (!f || !data) return ser;
    done.add(idx);
    const bare = ser.replace(/<c:dPt>[\s\S]*?<\/c:dPt>/g, "").replace(/<c:dLbls>[\s\S]*?<\/c:dLbls>/, "");
    const filled = f.hidden ? bare.replace(/<c:spPr>[\s\S]*?<\/c:spPr>/, NO_FILL) : f.edge ? edged(bare, f.edge) : bare;
    const marker = data === "<c:xVal>" ? filled.match(/<c:marker>[\s\S]*?<\/c:marker>/)?.[0] : undefined;
    const labels = f.labels ? labelsXml(f.labels, labelPt) : "";
    const points = f.mark ? bodiless(ser) : f.pointColors ? pointsXml(f.pointColors, marker) : "";
    const own = `${points}${labels}${f.mark ? markXml(f.mark, ser.match(/<a:srgbClr val="(\w+)"/)?.[1] ?? "000000", scale) : ""}`;
    return filled.replace(data, () => `${own}${data}`);
  });
  const missing = Object.keys(formats).filter((i) => !done.has(Number(i)));
  if (missing.length) throw new Error(`native chart: no series ${missing.join(", ")} to format`);
  const hidden = Object.entries(formats).filter(([, f]) => f.hidden).map(([i]) => `<c:legendEntry><c:idx val="${i}"/><c:delete val="1"/></c:legendEntry>`);
  return xml.replace(/(<c:legendPos val="\w+"\/>)/, `$1${hidden.join("")}`);
}

const escText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** #1097: Office turns category names that do not fit side by side; without a turn it breaks them into lines, but only
 *  a name wider than its slot, so names just as wide run into each other. The painter's lines are written into the names
 *  the chart shows; the workbook keeps them whole. */
export const levelCategoryNames = (chartXml: string, names: readonly (readonly string[])[]): string =>
  chartXml.replace(/<c:cat>[\s\S]*?<\/c:cat>/g, (cat) => cat.replace(/(<c:pt idx="(\d+)">\s*<c:v>)[^<]*(?=<\/c:v>)/g, (pt, head: string, i: string) => (names[+i]?.length > 1 ? head + names[+i].map(escText).join("\n") : pt)))
    .replace(/<c:catAx>[\s\S]*?<\/c:catAx>/g, (ax) => ax.replace(/(<c:txPr>\s*)<a:bodyPr\s*\/>(?=(?:(?!<c:txPr>)[\s\S])*$)/, '$1<a:bodyPr rot="0" vert="horz"/>'));

/** Sideways bars list the first category on top (a reversed category axis); PowerPoint then moves the value axis to
 *  the top as well, unless it crosses at the far end. */
export function firstCategoryOnTop(chartXml: string): string {
  return chartXml
    .replace(/<c:catAx>[\s\S]*?<\/c:catAx>/, (ax) => ax.replace(/<c:orientation val="\w+"\/>/, '<c:orientation val="maxMin"/>'))
    .replace(/<c:valAx>[\s\S]*?<\/c:valAx>/, (ax) => ax.replace(/<c:crosses val="\w+"\/>/, '<c:crosses val="max"/>').replace(/<c:tickLblPos val="\w+"\/>/, '<c:tickLblPos val="nextTo"/>'));
}
