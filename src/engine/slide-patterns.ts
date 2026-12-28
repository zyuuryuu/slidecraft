/**
 * slide-patterns.ts — page patterns for management reports: finished one-slide Markdown the AI picks by the
 * question the page answers, then fills with its own numbers (stage 4 of the expressiveness plan).
 *
 * A pattern is ordinary slide Markdown — no notation of its own, no layout pin and no colour other than theme
 * tokens, so it follows whatever template is open. The names are the common ones of management reporting
 * (KPI dashboard, variance bridge, …). The AI reads the menu (slidePatternMenu) and pulls one body at a time, the same
 * two steps as the diagram types. samples/deck-06-report-patterns.md is these slides in order
 * (tests/slide-patterns.test.ts keeps the two equal and every pattern free of diagnostics). Pure (R2).
 */

import { driverTree } from "./slide-pattern-tree";

export interface SlidePattern {
  id: string;
  label: string;
  /** The question the page answers — what the AI chooses by. */
  when: string;
  /** What to keep and what may change when filling it in. */
  tips: string;
  markdown: string;
}

const fence = (lang: string, body: string): string => `\`\`\`${lang}\n${body}\n\`\`\``;

const PANEL = "background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:10px";

/** One number card: label, value, and what it is compared with. */
const card = (label: string, value: string, note: string): string =>
  `<div style="flex:1; ${PANEL}; padding:12px 20px"><p>${label}</p><h2>${value}</h2><p>${note}</p></div>`;

/** One reason: the number that proves it on the left, the claim and its detail on the right. */
const reason = (value: string, claim: string, detail: string): string =>
  `<div style="flex:1; display:flex; gap:12px"><div style="width:210px; background:var(--accent1); border-radius:10px; padding:12px; display:flex; flex-direction:column; justify-content:center"><h2 style="text-align:center; color:var(--bg1)">${value}</h2></div><div style="flex:1; ${PANEL}; padding:12px 24px; display:flex; flex-direction:column; justify-content:center; gap:6px"><h3>${claim}</h3><p>${detail}</p></div></div>`;

/** A number card that fills a tall row: the same three lines, centred. */
const fact = (label: string, value: string, note: string): string =>
  `<div style="flex:1; ${PANEL}; padding:16px; display:flex; flex-direction:column; justify-content:center; gap:8px"><p style="text-align:center">${label}</p><h2 style="text-align:center">${value}</h2><p style="text-align:center">${note}</p></div>`;

/** A chart with what to read from it: the chart takes the wide side, two or three findings the narrow one. */
const chartWithFindings = (yaml: string, findings: [string, string][]): string =>
  fence("layout", `<div style="flex:1; display:flex; gap:24px">
<diagram style="flex:1">
${yaml}
</diagram>
<div style="width:320px; ${PANEL}; padding:16px 20px; display:flex; flex-direction:column; justify-content:center; gap:18px">
${findings.map(([head, detail]) => `<div><h3>${head}</h3><p>${detail}</p></div>`).join("\n")}
</div>
</div>`);

/** A chart under its own heading, for two charts side by side. */
const titledChart = (flex: number, title: string, yaml: string): string =>
  `<div style="flex:${flex}; display:flex; flex-direction:column; gap:4px">
<p><strong>${title}</strong></p>
<diagram>
${yaml}
</diagram>
</div>`;

export const SLIDE_PATTERNS: readonly SlidePattern[] = [
  {
    id: "executive-summary",
    label: "結論と根拠",
    when: "要するに何が言えるか。結論 1 つを、数字のある根拠 3 つで支える",
    tips: "題名に結論を書く。根拠は 2〜4 行。数字は全角 5 字分まで、説明は 1 行に収める",
    markdown: `# 今期は増収増益で来期はクラウドに集中する
> 2026 年度の総括

${fence("layout", `<div style="flex:1; display:flex; flex-direction:column; gap:14px">
${reason("+20%", "売上は 144 億円に伸びた", "クラウドが 52 億円から 80 億円に増えた")}
${reason("65 億円", "営業利益は計画を 5% 上回った", "価格改定の効果が原価の上昇を上回った")}
${reason("1.2%", "解約率は 0.7 ポイント下がった", "導入支援を契約後 90 日まで延ばした")}
</div>`)}`,
  },
  {
    id: "kpi-dashboard",
    label: "KPI ダッシュボード",
    when: "いまの状態はどうか。主要な数字 3〜4 個と、その推移・内訳を 1 枚で見せる",
    tips: "カードは 3〜4 枚で、必ず比較（計画比・前期）を添える。グラフは 2 つまで。layout ブロックの外に図を足さない",
    markdown: `# 主要 3 指標はすべて計画を上回った
> 2026 年度の経営指標

${fence("layout", `<div style="flex:1; display:flex; flex-direction:column; gap:16px">
<div style="display:flex; gap:16px">
${card("売上", "144 億円", "計画比 +8%")}
${card("営業利益", "65 億円", "計画比 +5%")}
${card("解約率", "1.2%", "前期 1.9%")}
</div>
<div style="flex:1; display:flex; gap:16px">
${titledChart(3, "四半期の売上（億円）", `type: xychart
title: ""
nodes: []
xychart:
  labels: true
  categories: [Q1, Q2, Q3, Q4]
  series:
    - {kind: bar, name: 売上, values: [31, 34, 37, 42]}`)}
${titledChart(2, "売上の内訳（億円）", `type: pie
title: ""
pie: {style: doughnut, center: "144"}
nodes:
  - {id: a, label: クラウド, value: 80}
  - {id: b, label: 保守, value: 32}
  - {id: c, label: 機器, value: 32}`)}
</div>
</div>`)}`,
  },
  {
    id: "trend-mix",
    label: "推移と構成",
    when: "合計はどう動き、何が動かしたか。期間ごとの合計と内訳",
    tips: "伝えたい系列だけを highlight に書く。目立たせる系列を先頭に書く（棒の一番下に来る）。系列は 4 つまで、期間は 8 つまで。割合の変化を見せるなら style: percent",
    markdown: `# 売上は 3 年で 1.6 倍に伸びクラウドが牽引
> 事業別の売上（億円）

${chartWithFindings(`type: xychart
title: ""
nodes: []
xychart:
  ylabel: 億円
  style: stacked
  labels: true
  highlight: [クラウド]
  categories: ["2023", "2024", "2025", "2026"]
  series:
    - {kind: bar, name: クラウド, values: [20, 35, 52, 80]}
    - {kind: bar, name: 保守, values: [30, 31, 31, 32]}
    - {kind: bar, name: 機器, values: [40, 38, 37, 32]}`, [["クラウドは 4 倍", "20 億円から 80 億円"], ["保守は横ばい", "30 億円前後を維持"], ["機器は縮小", "計画どおり 8 億円減"]])}`,
  },
  {
    id: "variance-bridge",
    label: "増減要因（ウォーターフォール）",
    when: "前回と今回の差は何で生まれたか。始まりと終わりの間を要因に分ける",
    tips: "始点＋増減の合計が終点と一致すること。要因は 3〜6 個、大きい順に増加、続けて減少。totals に始点と終点の名前を書く",
    markdown: `# 増益の主因は価格改定で為替が一部を打ち消した
> 営業利益の増減要因（億円）

${fence("diagram", `type: xychart
title: ""
nodes: []
xychart:
  ylabel: 億円
  style: waterfall
  labels: true
  totals: [前期, 今期]
  categories: [前期, 価格改定, 数量, 原価, 為替, 今期]
  series:
    - {kind: bar, name: 営業利益, values: [50, 18, 9, -7, -5, 65]}`)}`,
  },
  {
    id: "driver-tree",
    label: "要因の分解（ドライバーツリー）",
    when: "全体の数字を動かしたのはどの要因か。合計を 2 段に分け、効いた所を示す",
    tips: "下の段の差を足すと上の段の差に一致すること。分けるのは 2 段まで、右端は 4 個まで（3 つに分けるのは 1 段の木だけ）。太い枠は題名で触れる 1 個だけ。棒は全部の箱で同じ目盛り：高さ＝値÷いちばん大きい値×48px。小数のまま書く（丸めると小さな差が数字と合わない）。減った箱は塗らずに枠だけにし「↓」を付ける（例の「機器」を写す）。左上に棒の凡例、左下に単位を置く。名前と説明は 8 字まで。線の位置は flex の比で決まる：2 つに分ける所は縦線が 1・2・1、3 つなら縦線を 1・4・1、右の横線の間を 1・2・2・1 にする",
    markdown: `# 売上を伸ばしたのはクラウドの新規契約

${fence("layout", driverTree({
      label: "売上", change: "+24", before: 120, now: 144,
      parts: [
        { label: "クラウド", change: "+28", before: 52, now: 80, parts: [
          { label: "新規契約", change: "+18", before: 20, now: 38, note: "契約社数 1.8 倍", key: true },
          { label: "既存契約", change: "+10", before: 32, now: 42, note: "利用部門が増加" },
        ] },
        { label: "保守と機器", change: "−4", before: 68, now: 64, parts: [
          { label: "保守", change: "+1", before: 31, now: 32, note: "契約数は横ばい" },
          { label: "機器", change: "−5", before: 37, now: 32, note: "計画どおり縮小" },
        ] },
      ],
    }, { before: "前年", now: "今年", unit: "前年差（億円）" }, "来期の営業は新規契約に人を寄せる"))}`,
  },
  {
    id: "plan-vs-actual",
    label: "予実対比",
    when: "計画どおりか。項目ごとの計画・実績・差と、その理由",
    tips: "行は 7 つまで。highlight は説明が要る 1 行だけに付ける。理由は 15 字まで",
    markdown: `# 営業利益は計画を上回ったが販管費は超過
> 2026 年度の計画と実績（億円）

| 項目 | 計画 | 実績 | 差 | 計画比 | 主な理由 |
| :-- | --: | --: | --: | --: | :-- |
| 売上 | 133 | 144 | +11 | 108% | クラウドの新規契約 |
| 売上原価 | 40 | 43 | +3 | 108% | 売上に連動 |
| 粗利 | 93 | 101 | +8 | 109% | 価格改定 |
| 販管費 | 31 | 36 | +5 | 116% | 採用の前倒し |
| 営業利益 | 62 | 65 | +3 | 105% | 粗利の増加 |
<!-- highlight: row=5 -->`,
  },
  {
    id: "ranking",
    label: "順位の比較",
    when: "どれが大きいか。項目を大きい順に並べ、注目する 1 つを目立たせる",
    tips: "値の大きい順に書く。項目は 4〜10 個。highlight は 1 つ。長い項目名もそのまま入る",
    markdown: `# 解約理由の 4 割は導入の遅れ
> 解約した 120 社の理由（社）

${chartWithFindings(`type: xychart
title: ""
nodes: []
xychart:
  horizontal: true
  labels: true
  highlight: [導入の遅れ]
  categories: [導入の遅れ, 機能の不足, 担当者の異動, 価格, その他]
  series:
    - {kind: bar, name: 社数, values: [48, 26, 20, 16, 10]}`, [["上位 2 つで 6 割", "120 社のうち 74 社"], ["価格は 4 番目", "値下げの効果は小さい"], ["対策は導入支援", "契約後 90 日まで伴走"]])}`,
  },
  {
    id: "options-comparison",
    label: "案の比較",
    when: "どの案を選ぶか。同じ観点で案を並べ、推奨を示す",
    tips: "案は 2〜4 列、観点は 3〜6 行。記号には必ず根拠の値を添える。推奨の列を highlight で囲み、最後の行に総合評価を書く",
    markdown: `# 費用と期間で優位な B 案を推奨
> 基盤移行の 3 案の比較

| 観点 | A 案：自社構築 | B 案：クラウド（推奨） | C 案：段階移行 |
| :-- | :-: | :-: | :-: |
| 初期費用 | △ 1.2 億円 | ◎ 0.6 億円 | ○ 0.8 億円 |
| 移行期間 | ○ 6 か月 | ◎ 4 か月 | △ 10 か月 |
| 拡張性 | △ 増設が必要 | ◎ 自動で増減 | ○ 移行後に対応 |
| 運用の人数 | △ 5 人 | ○ 2 人 | ○ 3 人 |
| 総合 | △ | ◎ | ○ |
<!-- highlight: col=3 -->`,
  },
  {
    id: "portfolio",
    label: "事業ポートフォリオ（バブル）",
    when: "どこに資源を配分するか。2 つの指標と規模で事業・製品を配置する",
    tips: "点は 3〜8 個。size は規模（売上など）で sizeLabel に意味を書く。点が重なるときは xmin / xmax などで範囲を絞る",
    markdown: `# 投資は伸びと利益を両立するクラウドへ
> 事業の成長率・利益率・売上

${chartWithFindings(`type: scatter
title: ""
nodes: []
scatter:
  xlabel: 売上の成長率（%）
  ylabel: 利益率（%）
  sizeLabel: 売上
  highlight: [クラウド]
  series:
    - points:
        - {label: クラウド, x: 54, y: 48, size: 80}
        - {label: 保守, x: 3, y: 62, size: 32}
        - {label: 機器, x: -14, y: 21, size: 32}`, [["クラウドに集中", "伸びと利益が両方高い"], ["保守は維持", "利益率 62% を守る"], ["機器は縮小", "更新需要だけに絞る"]])}`,
  },
  {
    id: "priority-matrix",
    label: "優先順位（2×2）",
    when: "何から手を付けるか。効果と手間など 2 軸で施策を分ける",
    tips: "x・y は 0〜1（上端は象限名が入るので y は 0.8 まで）。施策は 4〜8 個で、名前は 8 字まで。右の要点は象限名とそろえる",
    markdown: `# 導入支援と料金表の見直しから着手する
> 施策の効果と手間

${chartWithFindings(`type: quadrant
title: ""
nodes: []
quadrant:
  xLow: 手間が小さい
  xHigh: 手間が大きい
  yLow: 効果が小さい
  yHigh: 効果が大きい
  q1: 計画して実施
  q2: すぐ着手
  q3: 余力で実施
  q4: 見送り
  points:
    - {label: 導入支援, x: 0.15, y: 0.77}
    - {label: 料金表, x: 0.25, y: 0.6}
    - {label: 基盤移行, x: 0.65, y: 0.74}
    - {label: 資料の統一, x: 0.12, y: 0.22}
    - {label: 独自端末, x: 0.65, y: 0.2}`, [["すぐ着手", "導入支援と料金表"], ["計画して実施", "基盤移行"], ["見送り", "独自端末"]])}`,
  },
  {
    id: "roadmap",
    label: "ロードマップ",
    when: "いつ何をするか。並行する作業と節目を時間の上に置く",
    tips: "start / end は startDate からの日数。作業は 5〜10 本、section は 2〜4 つ。節目は status: milestone で start と end を同じにする。日本の年度で区切る長い計画には yearStart: 4 を足す",
    markdown: `# 基盤移行は 4 か月で終え 8 月に切り替える
> 2027 年 4〜8 月の計画

${fence("diagram", `type: gantt
title: ""
nodes: []
gantt:
  startDate: "2027-04-01"
  style: roadmap
  tasks:
    - {name: 現行の棚卸し, section: 準備, start: 0, end: 21, status: done}
    - {name: 方式の決定, section: 準備, start: 21, end: 40, status: active}
    - {name: 環境の構築, section: 移行, start: 40, end: 75}
    - {name: データの移送, section: 移行, start: 65, end: 105}
    - {name: 利用者の教育, section: 定着, start: 80, end: 122}
    - {name: 切り替え, section: 定着, start: 122, end: 122, status: milestone}`)}`,
  },
  {
    id: "issues-actions",
    label: "課題と対策",
    when: "何が問題で、誰がいつまでに何をするか。課題・リスクの管理表",
    tips: "影響の大きい順に 3〜6 行。担当と期限を空けない。highlight は判断や支援が要る 1 行だけに付ける",
    markdown: `# 最優先の課題は人員の不足で 7 月までに補う
> 基盤移行の課題と対策

| 課題 | 影響 | 対策 | 担当 | 期限 |
| :-- | :-: | :-- | :-: | :-: |
| 移行の人員が 2 人足りない | 大 | 外部の技術者を契約する | 人事部 | 7/15 |
| 旧データの形式が不統一 | 中 | 変換の手順を先に試す | 情報部 | 6/30 |
| 利用者の習熟に時間がかかる | 中 | 部門ごとに研修を開く | 営業部 | 7/31 |
| 旧契約の終了日が近い | 小 | 1 か月の延長を交渉する | 購買部 | 6/15 |
<!-- highlight: row=2 -->`,
  },
  {
    id: "decision-request",
    label: "承認の依頼",
    when: "何を決めてほしいか。依頼する内容と、金額・効果・期限",
    tips: "依頼は 1 つに絞り、1 文で書く。金額・効果・期限の 3 つは欠かさない。最後に、決まらない場合の影響を 1 行で書く",
    markdown: `# 基盤移行に 0.6 億円の投資を承認いただきたい
> 本日の決議事項

${fence("layout", `<div style="flex:1; display:flex; flex-direction:column; gap:16px">
<div style="background:var(--accent1); border-radius:10px; padding:16px 28px"><p style="color:var(--bg1)">ご承認いただきたいこと</p><h2 style="color:var(--bg1)">B 案での移行開始と予算 0.6 億円</h2></div>
<div style="flex:1; display:flex; gap:16px">
${fact("投資額", "0.6 億円", "初期費用のみ")}
${fact("効果", "年 0.4 億円", "1.5 年で回収")}
${fact("決定の期限", "4 月 20 日", "8 月の切り替えに必要")}
</div>
<div style="border:2px solid var(--accent1); border-radius:10px; padding:12px 24px"><p><strong>決まらない場合：</strong>旧契約の延長に月 500 万円かかる</p></div>
</div>`)}`,
  },
];

/** The menu: what the AI chooses from before pulling one body. */
export const slidePatternMenu = (): { id: string; label: string; when: string }[] =>
  SLIDE_PATTERNS.map(({ id, label, when }) => ({ id, label, when }));

export const slidePatternById = (id: string): SlidePattern | undefined =>
  SLIDE_PATTERNS.find((p) => p.id === id.trim().toLowerCase());
