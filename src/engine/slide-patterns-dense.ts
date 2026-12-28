/**
 * slide-patterns-dense.ts — the page patterns that state ONE claim with everything it stands on (5 to 8 elements): the
 * chart, the figures in line with its bars, what to read from it, the so-what and the source. Dense by structure, not by
 * words: whatever belongs to a bar sits in the chart's own table, so it lines up on every template. Pure (R2).
 */

import { fence, soWhat, type SlidePattern } from "./slide-pattern-parts";

const page = (inside: string, conclusion: string): string =>
  fence("layout", `<div style="flex:1; display:flex; flex-direction:column; gap:12px">
${inside}
${soWhat(conclusion)}
</div>`);

/** One finding: its number in a filled square, the claim, the detail. */
const finding = (n: number, claim: string, detail: string): string =>
  `<div style="display:flex; gap:10px; align-items:center"><div style="width:36px; height:36px; background:var(--accent1); border-radius:18px; display:flex; flex-direction:column; justify-content:center"><p style="text-align:center; color:var(--bg1)"><strong>${n}</strong></p></div><div style="flex:1"><p><strong>${claim}</strong></p><p>${detail}</p></div></div>`;

export const DENSE_PATTERNS: readonly SlidePattern[] = [
  {
    id: "chart-so-what",
    label: "分析と示唆",
    when: "どこに集まり、何をすべきか。棒と列、読み取り、示唆",
    tips: "棒は大きい順に 4〜6 本、table の列は 2〜3 つ。読み取りは 2〜3 個で、見出し 8 字、説明 9 字まで。示唆は次の行動を 1 文で書く",
    markdown: `# 伸びの 8 割は製造業で来期も製造業に寄せる
> 業種別の売上（億円）と伸び・粗利率・解約率

${page(`<div style="flex:1; display:flex; gap:24px">
<diagram style="flex:1">
type: xychart
title: ""
nodes: []
xychart:
  horizontal: true
  labels: true
  highlight: [製造]
  categories: [製造, 小売, 金融, 医療, 公共]
  series:
    - {kind: bar, name: 売上, values: [52, 34, 28, 18, 12]}
  table:
    - {name: 伸び, values: ["+58%", "+10%", "+4%", "+13%", "−8%"]}
    - {name: 粗利率, values: [74%, 68%, 71%, 66%, 59%]}
    - {name: 解約率, values: [0.6%, 1.9%, 0.9%, 1.2%, 2.4%]}
</diagram>
<div style="width:300px; display:flex; flex-direction:column; justify-content:center; gap:8px">
${finding(1, "製造だけが急伸", "更新の需要を取れた")}
${finding(2, "粗利率も最も高い", "標準の機能で足りる")}
${finding(3, "公共は縮小", "個別の対応が重い")}
</div>
</div>`, "営業 10 人を製造へ移し公共の新規の受注は止める")}

Source: 販売管理データ（2026 年度）`,
  },
  {
    id: "process-diagnosis",
    label: "工程の診断",
    when: "どこで止まり、どう直すか。工程別の日数・原因・打ち手",
    tips: "工程は 4〜6 個、順番どおりに書く。日数は 2 桁まで（桁が多いと細い棒の数字が重なる）。原因と打ち手は 1 つ 7 字まで。highlight は止まっている工程 1 つ。colors は待ちに accent1、作業に accent2（accent3 は accent1 の濃淡のテンプレートがあり、薄くなる行で見分けにくい）。示唆には直した後の合計を書く",
    markdown: `# 導入までの 40 日のうち 14 日は審査の順番待ち
> 工程ごとの日数と原因・打ち手

${page(`<diagram style="flex:1">
type: xychart
title: ""
nodes: []
xychart:
  horizontal: true
  style: stacked
  labels: true
  highlight: [審査]
  colors:
    - {name: 待ち, color: accent1}
    - {name: 作業, color: accent2}
  categories: [申し込み, 審査, 設定, 教育, 切り替え]
  series:
    - {kind: bar, name: 作業, values: [2, 3, 5, 4, 2]}
    - {kind: bar, name: 待ち, values: [2, 14, 4, 2, 2]}
  table:
    - {name: 原因, values: [書類の不備, 担当が 1 人, 手順がばらつく, 日程が合わない, 夜間だけの作業]}
    - {name: 打ち手, values: [入力時に検査, 基準で自動化, 型をそろえる, 動画に変える, 昼にも行う]}
</diagram>`, "審査の待ちを 4 日に縮めると全体は 30 日になる")}

Source: 導入の記録（2026 年度の 86 件の中央値）`,
  },
  {
    id: "whole-to-part",
    label: "全体と内訳",
    when: "全体のどこが大きく、その中のどこに手を打つか",
    tips: "左の円で目立たせる 1 つを、右の棒で分ける。右の合計は左のその値に一致すること。項目名は 5 字まで。table は打ち手（6 字まで）と見込みの 2 列まで",
    markdown: `# 費用の半分は人件費で先に減らすのは保守
> 2026 年度の費用と打ち手

${page(`<div style="flex:1; display:flex; gap:12px">
<div style="flex:3; display:flex; flex-direction:column; gap:4px">
<p><strong>費用の割合（%）</strong></p>
<diagram>
type: pie
title: ""
pie: {style: doughnut, center: "79\\n億円", highlight: [人件費]}
nodes:
  - {id: a, label: 人件費, value: 40}
  - {id: b, label: 仕入れ, value: 15}
  - {id: c, label: その他, value: 24}
</diagram>
</div>
<div style="width:24px; display:flex; align-items:center"><svg viewBox="0 0 28 80"><polygon points="0,0 28,40 0,80" fill="var(--accent1)"/></svg></div>
<div style="flex:5; display:flex; flex-direction:column; gap:4px">
<p><strong>人件費 40 億円の内訳</strong></p>
<diagram>
type: xychart
title: ""
nodes: []
xychart:
  horizontal: true
  labels: true
  highlight: [保守]
  categories: [開発, 保守, 営業, 導入支援, 管理]
  series:
    - {kind: bar, name: 人件費, values: [12, 11, 8, 6, 3]}
  table:
    - {name: 打ち手, values: [部品の共通化, 返答を自動化, 訪問を半減, 研修を動画に, 申請を電子化]}
    - {name: 見込み, values: ["−0.8", "−1.5", "−0.3", "−0.4", "−0.1"]}
</diagram>
</div>
</div>`, "見込む 3.1 億円のうち 2.3 億円は保守と開発で減らす")}

Source: 管理会計（2026 年度）`,
  },
];
