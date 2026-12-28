/**
 * pptx-native-second-axis.ts — #1126: gives some series of a native chart PowerPoint's second pair of axes: lines read
 * on the right, or bars that keep a gap width of their own (the marks of a target). PptxGenJS can write a second pair
 * only together with options that change the first one, so the pair is written here as a copy of the first.
 * Pure logic (R2).
 */
import type { SecondAxis } from "./pptx-native-chart-base";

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
    const title = val.match(/<c:title>[\s\S]*?<\/c:title>/)?.[0] ?? cat.match(/<c:title>[\s\S]*?<\/c:title>/)?.[0];
    if (axis.shown.title && title) val2 = val2.replace(/(<c:axPos val="\w+"\s*\/>)/, () => `<c:axPos val="r"/>${title.replace(/<a:t>[\s\S]*?<\/a:t>/, `<a:t>${esc(axis.shown!.title!)}</a:t>`)}`);
  }
  // The second pair follows the first; both are listed after the chart groups.
  return groups.replace(/(<\/c:(?:valAx|catAx|serAx)>)(?![\s\S]*<\/c:(?:valAx|catAx|serAx)>)/, (end) => `${end}${val2}${cat2}`);
}
