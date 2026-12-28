/**
 * pptx-native-second-axis.ts — #1126: gives some series of a native chart PowerPoint's second pair of axes: lines read
 * on the right, or bars that keep a gap width of their own (the marks of a target). PptxGenJS can write a second pair
 * only together with options that change the first one, so the pair is written here as a copy of the first.
 * Pure logic (R2).
 */
import type { AxisLook, AxisName, SecondAxis } from "./pptx-native-chart-base";

const CAT = "2094734600";
const VAL = "2094734601";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const put = (xml: string, tag: string, val: string | number) => xml.replace(new RegExp(`<c:${tag} val="[^"]*"\\s*/>`), `<c:${tag} val="${val}"/>`);

export function addSecondAxis(chartXml: string, axis: SecondAxis): string {
  let moved = 0;
  const groups = chartXml.replace(/<c:(bar|line|area)Chart>[\s\S]*?<\/c:\1Chart>/g, (group) => {
    if (!axis.series.includes(Number(group.match(/<c:ser>\s*<c:idx val="(\d+)"/)?.[1]))) return group;
    moved += (group.match(/<c:ser>/g) ?? []).length;
    return group.replace(/<c:axId val="\d+"\s*\/>\s*<c:axId val="\d+"\s*\/>/, `<c:axId val="${CAT}"/><c:axId val="${VAL}"/>`);
  });
  const cat = groups.match(/<c:catAx>[\s\S]*?<\/c:catAx>/)?.[0];
  const val = groups.match(/<c:valAx>[\s\S]*?<\/c:valAx>/)?.[0];
  if (!cat || !val || moved !== axis.series.length) throw new Error(`native chart: moved ${moved} of ${axis.series.length} series to the second axis`);
  const plain = (xml: string) => xml.replace(/<c:title>[\s\S]*?<\/c:title>\s*/, "").replace(/<c:majorGridlines>[\s\S]*?<\/c:majorGridlines>\s*/, "").replace(/<c:minorGridlines>[\s\S]*?<\/c:minorGridlines>\s*/, "");
  const cat2 = put(put(put(plain(cat), "axId", CAT), "crossAx", VAL), "delete", 1);
  let val2 = put(put(put(put(plain(val), "axId", VAL), "crossAx", CAT), "min", axis.min), "max", axis.max);
  val2 = put(put(val2, "delete", axis.shown ? 0 : 1), "crosses", "max");
  if (axis.shown) {
    val2 = put(val2, "axPos", "r").replace(/<c:majorUnit val="[^"]*"\s*\/>/, "").replace(/(<c:crossBetween val="\w+"\s*\/>)/, `$1<c:majorUnit val="${axis.shown.step}"/>`)
      .replace(/<c:numFmt [^>]*\/>/, `<c:numFmt formatCode="${esc(axis.shown.format)}" sourceLinked="0"/>`);
  }
  // The second pair follows the first; both are listed after the chart groups.
  return groups.replace(/(<\/c:(?:valAx|catAx|serAx)>)(?![\s\S]*<\/c:(?:valAx|catAx|serAx)>)/, (end) => `${end}${val2}${cat2}`);
}

/** Each value axis with a number format and a place of the numbers of its own, in the order of the file. */
export function styleAxes(chartXml: string, looks: readonly AxisLook[]): string {
  let n = 0;
  return chartXml.replace(/<c:valAx>[\s\S]*?<\/c:valAx>/g, (ax) => {
    const look = looks[n++];
    if (!look) return ax;
    const formatted = ax.replace(/<c:numFmt [^>]*\/>/, () => `<c:numFmt formatCode="${esc(look.format)}" sourceLinked="0"/>`);
    return look.low ? put(formatted, "tickLblPos", "low") : formatted;
  });
}

/** Takes the axis titles out and writes the category axis' at a place of its own. The value axes' names stand level
 *  above their numbers, where LibreOffice wraps a title in a narrow chart: they are drawn as shapes. */
export function placeAxisNames(chartXml: string, category: AxisName | undefined, look: { pt: number; font: string; color: string }): string {
  const bare = chartXml.replace(/<c:(cat|val)Ax>[\s\S]*?<\/c:\1Ax>/g, (ax) => ax.replace(/<c:title>[\s\S]*?<\/c:title>/, ""));
  if (!category) return bare;
  const run = `<a:solidFill><a:srgbClr val="${look.color}"/></a:solidFill><a:latin typeface="${esc(look.font)}"/><a:ea typeface="${esc(look.font)}"/>`;
  const sz = Math.round(look.pt * 100);
  const title = `<c:title><c:tx><c:rich><a:bodyPr rot="0" vert="horz"/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${sz}" b="0">${run}</a:defRPr></a:pPr><a:r><a:rPr lang="ja-JP" sz="${sz}" b="0">${run}</a:rPr><a:t>${esc(category.text)}</a:t></a:r></a:p></c:rich></c:tx>`
    + `<c:layout><c:manualLayout><c:xMode val="edge"/><c:yMode val="edge"/><c:x val="${category.x.toFixed(5)}"/><c:y val="${category.y.toFixed(5)}"/></c:manualLayout></c:layout><c:overlay val="0"/></c:title>`;
  return bare.replace(/<c:catAx>[\s\S]*?<\/c:catAx>/, (ax) => ax.replace(/<c:numFmt /, () => `${title}<c:numFmt `)); // the first one is the visible one
}

/** Lines from edge to edge of the plot: the value axis crosses on the categories instead of between them. */
export const crossOnCategories = (chartXml: string) => chartXml.replace(/<c:crossBetween val="between"\s*\/>/g, '<c:crossBetween val="midCat"/>');
