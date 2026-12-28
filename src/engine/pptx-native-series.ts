/**
 * pptx-native-series.ts — #1062: writes what PptxGenJS cannot say about one series into the chart XML: no fill, the
 * fill of single points, and data labels with their own position, colour and number format per series and point.
 * Element order follows dml-chart.xsd (dPt, dLbls, then cat). Pure logic (R2).
 */
import type { SeriesFormat, SeriesLabels } from "./pptx-native-chart-base";

const LABEL_PT = 10;
const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const solid = (rgb: string) => `<a:solidFill><a:srgbClr val="${rgb}"/></a:solidFill>`;

/** The children a single label and a series' labels have in common. */
function labelBody(l: SeriesLabels, format: string, color: string): string {
  const font = attr(l.font);
  return `<c:numFmt formatCode="${attr(format)}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>`
    + `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${LABEL_PT * 100}" b="${l.bold ? 1 : 0}">${solid(color)}`
    + `<a:latin typeface="${font}"/><a:ea typeface="${font}"/></a:defRPr></a:pPr><a:endParaRPr lang="ja-JP"/></a:p></c:txPr>`
    + (l.position ? `<c:dLblPos val="${l.position}"/>` : "")
    + `<c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/>`;
}

/** A moved label would otherwise get a line back to its point (LibreOffice draws one by default). */
const NO_LEADER_LINES = '<c:extLst><c:ext uri="{CE6537A1-D6FC-4f65-9D91-7224C49458BB}" xmlns:c15="http://schemas.microsoft.com/office/drawing/2012/chart"><c15:showLeaderLines val="0"/></c:ext></c:extLst>';

function labelsXml(l: SeriesLabels): string {
  const shift = (i: number) => (l.shiftX?.[i] ? `<c:layout><c:manualLayout><c:x val="${l.shiftX[i]}"/><c:y val="0"/></c:manualLayout></c:layout>` : "");
  const own = [...new Set([l.pointFormats, l.pointColors, l.shiftX].flatMap((m) => Object.keys(m ?? {})).map(Number))].sort((a, b) => a - b);
  const points = own.map((i) => `<c:dLbl><c:idx val="${i}"/>${shift(i)}${labelBody(l, l.pointFormats?.[i] ?? l.format, l.pointColors?.[i] ?? l.color)}</c:dLbl>`);
  return `<c:dLbls>${points.join("")}${labelBody(l, l.format, l.color)}${l.shiftX ? NO_LEADER_LINES : ""}</c:dLbls>`;
}

const pointsXml = (colors: Record<number, string>) =>
  Object.entries(colors).map(([i, c]) => `<c:dPt><c:idx val="${i}"/><c:invertIfNegative val="0"/><c:bubble3D val="0"/><c:spPr>${solid(c)}</c:spPr></c:dPt>`).join("");

const NO_FILL = "<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>";

/** Applies each format to the series of that index; a hidden series also leaves the legend. Throws when the XML has
 *  no such series: a chart with a visible base would show wrong amounts. */
export function formatSeries(chartXml: string, formats: Readonly<Record<number, SeriesFormat>>): string {
  const done = new Set<number>();
  const xml = chartXml.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, (ser) => {
    const idx = Number(ser.match(/<c:idx val="(\d+)"/)?.[1]);
    const f = formats[idx];
    if (!f || !ser.includes("<c:cat>")) return ser;
    done.add(idx);
    const bare = ser.replace(/<c:dPt>[\s\S]*?<\/c:dPt>/g, "").replace(/<c:dLbls>[\s\S]*?<\/c:dLbls>/, "");
    const filled = f.hidden ? bare.replace(/<c:spPr>[\s\S]*?<\/c:spPr>/, NO_FILL) : bare;
    return filled.replace("<c:cat>", `${f.pointColors ? pointsXml(f.pointColors) : ""}${f.labels ? labelsXml(f.labels) : ""}<c:cat>`);
  });
  const missing = Object.keys(formats).filter((i) => !done.has(Number(i)));
  if (missing.length) throw new Error(`native chart: no series ${missing.join(", ")} to format`);
  const hidden = Object.entries(formats).filter(([, f]) => f.hidden).map(([i]) => `<c:legendEntry><c:idx val="${i}"/><c:delete val="1"/></c:legendEntry>`);
  return xml.replace(/(<c:legendPos val="\w+"\/>)/, `$1${hidden.join("")}`);
}

/** Sideways bars list the first category on top (a reversed category axis); PowerPoint then moves the value axis to
 *  the top as well, unless it crosses at the far end. */
export function firstCategoryOnTop(chartXml: string): string {
  return chartXml
    .replace(/<c:catAx>[\s\S]*?<\/c:catAx>/, (ax) => ax.replace(/<c:orientation val="\w+"\/>/, '<c:orientation val="maxMin"/>'))
    .replace(/<c:valAx>[\s\S]*?<\/c:valAx>/, (ax) => ax.replace(/<c:crosses val="\w+"\/>/, '<c:crosses val="max"/>').replace(/<c:tickLblPos val="\w+"\/>/, '<c:tickLblPos val="nextTo"/>'));
}
