/**
 * pptx-native-office.ts — ネイティブ chart の XML のうち、Office が読まない・LibreOffice と読み方が違う書き方を直す。
 *
 * PptxGenJS の出力と、その後の書き換え（pptx-native-chart-parts / pptx-native-series）が全部終わった XML に 1 回掛ける。
 * 根拠は [MS-OI29500]（Office の実装メモ）。番号はその節番号。
 *  - グラフの種類の直下の dLbls に numFmt / txPr / showLeaderLines は置けない（2.1.1457）。表示の有無だけを残す。
 *  - showLeaderLines は円とドーナツだけ（2.1.1549）。
 *  - 日本語の書体。PptxGenJS は latin しか書かない。テーマの日本語書体を書かないと PowerPoint が別の書体を選ぶ。
 *  - 角丸の外枠（roundedCorners）は使わない。
 *  - 円のラベルは「値と割合」。両方を出すとき、書式コードが値と割合のどちらに掛かるかは資料が食い違うので、
 *    どちらに掛かっても同じ文字になる書き方にする（pieLabels）。
 *
 * Pure logic (R2).
 */
import { withoutCharset, type DiagramFonts } from "./diagram-fonts";
import type { NativeChartParts } from "./pptx-native-chart-parts";
import { sliceFormat, sliceTexts } from "./xychart-data";

const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const GROUP = /<c:(\w+)Chart>[\s\S]*?<\/c:\1Chart>/g;
const LEADER_LINES = /\s*<c:showLeaderLines val="\d"\/>/g;

/** 書体を書いた所すべてに、日本語の書体を並べて書く（既にある指定は置き換える。順は latin, ea, cs）。 */
export const withEaFont = (xml: string, ea: string): string =>
  xml.replace(/<a:ea typeface="[^"]*"[^>]*\/>/g, "").replace(/<a:latin typeface="[^"]*"[^>]*\/>/g, (latin) => `${latin}<a:ea typeface="${escAttr(ea)}"/>`);

/** 系列の外（種類の直下）の dLbls を、Office が認める項目だけにする。 */
function groupLabels(group: string): string {
  const parts = group.split(/(<c:ser>[\s\S]*?<\/c:ser>)/);
  return parts.map((p) => (p.startsWith("<c:ser>") ? p : p.replace(/<c:dLbls>[\s\S]*?<\/c:dLbls>/g, (d) =>
    `<c:dLbls>${(d.match(/<c:show(?!LeaderLines)\w+ val="\d"\/>/g) ?? []).join("")}</c:dLbls>`))).join("");
}

const SEPARATOR = "<c:separator>\n</c:separator>";
const pointValues = (ser: string) =>
  [...(ser.match(/<c:val>[\s\S]*?<\/c:val>/)?.[0] ?? "").matchAll(/<c:pt idx="(\d+)">\s*<c:v>([^<]*)<\/c:v>/g)].map((m) => ({ idx: m[1], value: Number(m[2]) }));

/**
 * 値と割合のラベル。値がすべて 1 以上で扇が 2 つ以上なら、割合は必ず 1 未満なので、条件つきの書式
 * `[<1]0%;General`（1,000 以上があれば桁の区切りも、sliceFormat）が値にも割合にも正しく働く（データを直すとラベルも付いてくる）。それ以外は区別が付かない
 * ので、文字を固定で書く。まとめて書く既定（dLbls 直下）も扇ごとの指定と同じ中身にする。
 */
function pieLabels(group: string): string {
  return group.replace(/<c:ser>[\s\S]*?<\/c:ser>/g, (ser) => {
    if (!/<c:showPercent val="1"\/>/.test(ser) || !/<c:showVal val="1"\/>/.test(ser)) return ser;
    const points = pointValues(ser);
    const total = points.reduce((sum, p) => sum + p.value, 0);
    const linked = points.length > 1 && points.every((p) => p.value >= 1);
    const format = sliceFormat(points.map((p) => p.value));
    // LibreOffice は値のほうをデータの書式で書く
    const data = format === "General" ? ser : ser.replace(/(<c:val>[\s\S]*?<c:numCache>)(?:\s*<c:formatCode>[^<]*<\/c:formatCode>)?/, `$1<c:formatCode>${format}</c:formatCode>`);
    return data.replace(/<c:dLbls>[\s\S]*?<\/c:dLbls>/, (labels) => {
      const shown = labels
        .replace(/<c:showVal val="\d"\/>/g, '<c:showVal val="1"/>').replace(/<c:showCatName val="\d"\/>/g, '<c:showCatName val="0"/>')
        .replace(/(<c:showBubbleSize val="\d"\/>)(?!\s*<c:separator>)/g, `$1${SEPARATOR}`);
      if (linked) return shown.replace(/<c:numFmt formatCode="[^"]*"/g, `<c:numFmt formatCode="${`[<1]0%;${format}`.replace(/</g, "&lt;")}"`);
      return shown.replace(/<c:dLbl>[\s\S]*?<\/c:dLbl>/g, (label) => {
        const p = points.find((q) => q.idx === label.match(/<c:idx val="(\d+)"/)?.[1]);
        const style = label.match(/<a:defRPr\b([^>]*)>([\s\S]*?)<\/a:defRPr>/);
        if (!p || !style || total <= 0) return label;
        const run = (t: string) => `<a:p><a:r><a:rPr lang="ja-JP"${style[1]}>${style[2]}</a:rPr><a:t>${t}</a:t></a:r></a:p>`;
        return label.replace(/(<c:idx val="\d+"\/>)/, `$1<c:tx><c:rich><a:bodyPr/><a:lstStyle/>${run(sliceTexts(points.map((q) => q.value))[points.indexOf(p)])}${run(`${Math.round((p.value / total) * 100)}%`)}</c:rich></c:tx>`);
      });
    });
  });
}

/** chart パートの XML を Office の読み方に合わせる。`fonts` ＝ テンプレートの書体（無ければ書体は触らない）。 */
export function officeChartXml(chartXml: string, fonts?: DiagramFonts): string {
  const xml = chartXml.replace(/<c:roundedCorners val="1"\/>/, '<c:roundedCorners val="0"/>').replace(GROUP, (group, kind: string) => {
    const g = groupLabels(group);
    return kind === "pie" || kind === "doughnut" ? pieLabels(g) : g.replace(LEADER_LINES, "");
  });
  if (!fonts) return xml;
  // グラフの題名だけが見出しの書体（plotArea より前にある title）
  const at = xml.indexOf("<c:plotArea>");
  return withEaFont(xml.slice(0, at), fonts.headingEa) + withEaFont(xml.slice(at), fonts.bodyEa);
}

/** グラフ 1 個分のパーツを仕上げる。ドーナツ中央の文字は 1 行目が見出し、2 行目からが本文の書体。 */
export function officeChartParts(parts: NativeChartParts, fonts?: DiagramFonts): NativeChartParts {
  let run = 0;
  const plain = withoutCharset(parts.frameXml);
  const frameXml = fonts
    ? plain.replace(/<a:r>[\s\S]*?<\/a:r>/g, (r) => withEaFont(r, run++ ? fonts.bodyEa : fonts.headingEa))
    : plain;
  const drawing = fonts && parts.drawingXml ? { drawingXml: withEaFont(parts.drawingXml, fonts.bodyEa) } : {}; // グラフの中の図形の文字
  return { ...parts, frameXml, chartXml: officeChartXml(parts.chartXml, fonts), ...drawing };
}
