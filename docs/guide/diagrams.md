# 図（ダイアグラム）

Alledito の図は、**PPTX 上でも編集可能なネイティブ図形**として出力されます。画像として貼り付けるのではないので、書き出した `.pptx` を PowerPoint で開けば、箱・矢印・テキストをそのまま手直しできます。プレビュー（SVG）と PPTX は同じ描画ロジックから生成されるため、見たままの結果になります。

図の書き方は 2 通りあります。

| 書き方 | 記法 | 使える種類 |
|---|---|---|
| ` ```diagram ` | **DiagramSpec**（YAML / JSON） | ネイティブ **13 種** |
| ` ```mermaid ` | Mermaid 記法 | 上記 13 種に相当するもの＋ **class / state / ER / mindmap** |

図は本文の代わりとして 1 スライドに置けるほか、`<!-- col -->` などの[カラム区切り](/guide/markdown-authoring)の中にも置けます。

::: tip どちらを使うべきか
迷ったら ` ```diagram ` を使ってください。Alledito がネイティブに描くために設計した正準フォーマットで、後述の全フィールドがそのまま効きます。`mermaid` フェンスは、既存の Mermaid 資産を再利用したい場合や、`class` / `state` / `ER` / `mindmap` を描きたい場合に使います。
:::

---

## `diagram` フェンス — ネイティブ 13 種

` ```diagram ` の中に、`type:` を持つ **DiagramSpec** を YAML（または JSON）で書きます。

著作できるネイティブ図は次の **13 種**です（`type` に指定する値）：

| `type` | 用途 |
|---|---|
| `flowchart` | フローチャート（箱と矢印・判定分岐） |
| `network` | ネットワーク／構成図（アイコン付きノード） |
| `orgchart` | 組織図・階層・内訳 |
| `sequence` | シーケンス図（時系列のやり取り） |
| `timeline` | タイムライン・年表・ロードマップ |
| `quadrant` | 四象限マトリクス（2×2） |
| `pie` | 円グラフ・ドーナツ（構成比） |
| `gantt` | ガントチャート（スケジュール） |
| `journey` | カスタマージャーニー（満足度つき） |
| `xychart` | 棒・折れ線・面グラフ、増減の内訳（ウォーターフォール） |
| `scatter` | 散布図・バブルチャート（2 つの数の関係） |
| `radar` | レーダーチャート（多軸比較） |
| `kpi` | KPI カード（大きな数字タイル） |

::: details 13 種の全体像 — ノード系とチャート系
DiagramSpec には 2 系統があります。

- **ノード系**（`flowchart` / `network` / `orgchart` / `sequence` / `timeline`）は `nodes`（`id` / `label` / `shape` / `icon` / `class` / `group` …）と `edges`（`from` / `to` / `label` …）の語彙を共有します。
- **チャート系**（`quadrant` / `pie` / `gantt` / `xychart` / `scatter` / `radar` / `kpi`）は多くの場合 `nodes: []` にして、`type` ごとの専用トップレベルフィールド（`quadrant:` / `gantt:` / `xychart:` / `scatter:` / `radar:` / `kpi:`）にデータを書きます（`pie` だけはノードにも値を持たせます）。

`nodes` は常に必須フィールドです。チャート系でノードを使わない場合は明示的に `nodes: []` と書いてください。
:::

::: tip 図の題名と、描かれない文字
図に `title` を書くと、**1 枚に図や表などを 2 つ以上並べたとき**に、その図の上に小さな見出しとして出ます（「2024年度」「2025年度」の円グラフを並べるときなど）。図が 1 つだけのときは描かないので、スライドの題名に書いてください（円グラフと `xychart` / `scatter` / `radar` は 1 つでも描きます）。

円グラフの `groups` のように、その種類の図が使わない項目に書いた文字は描かれません。レビューの `figure-text-lost` が、どの文字かを知らせます。
:::

以下、13 種すべての最小例です。そのままフェンスに貼れば描画されます。

### flowchart — フローチャート

箱と矢印。`shape` は `rect` / `rounded_rect` / `diamond` / `circle` / `oval` / `hexagon` から選べます（省略時は `rect`）。エッジに `label` を付けると分岐条件などを表せます。

```diagram
type: flowchart
direction: LR
nodes:
  - { id: a, label: 開始, shape: rounded_rect }
  - { id: b, label: 判定, shape: diamond }
  - { id: c, label: 完了 }
edges:
  - { from: a, to: b }
  - { from: b, to: c, label: OK }
```

箱には `sublabel` で短い補足を足せます（「−12%」のような数字は名前より大きく描きます）。担当ごとの帯に分けるには `lanes` を、いくつかの箱を枠で囲むには `groups` を使います。`groups` に `parent` を書くと、枠の中に枠を置けます。

```diagram
type: flowchart
direction: LR
lanes:
  - { id: sales, label: 営業 }
  - { id: acc, label: 経理 }
nodes:
  - { id: r, label: 請求書を受け取る, lane: sales }
  - { id: c, label: 照合する, sublabel: 2営業日, lane: acc }
edges:
  - { from: r, to: c }
```

### network — ネットワーク図

`flowchart` と同じ構造ですが、各ノードに `icon` を付けます。`server` / `database` / `cloud` など多数の組み込みアイコンが使え、PPTX でもネイティブなグリフとして描かれます。

```diagram
type: network
nodes:
  - { id: web, label: Web, icon: server }
  - { id: db,  label: DB,  icon: database }
edges:
  - { from: web, to: db }
```

::: tip アイコン名
利用できるアイコン名は多数あり（`server` / `database` / `cloud` / `router` / `firewall` / `loadbalancer` / `user` / `storage` …）、別名も認識されます。図の生成を AI に任せる場合、AI には利用可能なアイコン一覧が渡されるため、適切なアイコンが自動で選ばれます。→ [AI設定](/guide/ai-setup)
:::

### orgchart — 組織図

`direction: TB`（上から下）で階層を描きます。各エッジは「親 → 子」のレポートラインです。

```diagram
type: orgchart
direction: TB
nodes:
  - { id: ceo, label: CEO }
  - { id: cto, label: CTO }
  - { id: cfo, label: CFO }
edges:
  - { from: ceo, to: cto }
  - { from: ceo, to: cfo }
```

### sequence — シーケンス図

`nodes` は登場者（参加者）、`edges` は**順番通りのメッセージ**です（配列内の位置がメッセージのインデックスになります）。任意で `fragments`（`alt` / `loop` / `opt` / `par` の囲み枠）や `activations`（ライフラインの活性区間）を付けられます。

```diagram
type: sequence
nodes:
  - { id: u, label: User }
  - { id: s, label: Server }
edges:
  - { from: u, to: s, label: request }
  - { from: s, to: u, label: response }
fragments:
  - { kind: opt, label: if cached, from: 1, to: 1 }
```

::: details fragment / activation の指定
- `fragments`：`kind` は `alt` / `loop` / `opt` / `par`。`from` / `to` はメッセージインデックス（0 始まり・両端含む）の範囲。`alt` / `par` は `dividers`（`else` / `and` の区切り線）を持てます。
- `activations`：`{ participant, from, to }` で、特定参加者のライフラインが「処理中」の区間を示します。
- 非同期メッセージ（Mermaid の `-)`）はエッジ側で `style: { async: true }` を指定します。
:::

### timeline — タイムライン

`nodes` を時系列順に並べます。期の下のカードには、出来事を `attributes`（1 件につき 1 枚）で、説明を 1 つだけ書くなら `sublabel` で書きます。連続する期を `group:` でまとめるとフェーズ帯になります。エッジは不要です。名前がどれも日付（「2012年 創業」「2020年4月 開始」など）で始まるときは、間隔が年月の差に合います。等間隔になるのは、日付のない名前があるときと、近い年どうしの文字が入らないときです。

```diagram
type: timeline
nodes:
  - { id: p1, label: 2023 企画, attributes: [市場調査, 予算の承認], group: Phase 1 }
  - { id: p2, label: 2024 開発, group: Phase 1 }
  - { id: p3, label: 2025 公開, group: Phase 2 }
```

### quadrant — 四象限マトリクス

`nodes: []` とし、`quadrant` オブジェクトに軸の両端（`xLow` / `xHigh` / `yLow` / `yHigh`）、各象限のラベル（`q1` 右上・`q2` 左上・`q3` 左下・`q4` 右下）、プロット点（`points`、`x` / `y` は 0〜1）を書きます。

```diagram
type: quadrant
nodes: []
quadrant:
  xLow: 低コスト
  xHigh: 高コスト
  yLow: 低効果
  yHigh: 高効果
  q1: 最優先
  q2: 要検討
  q3: 見送り
  q4: 次点
  points:
    - { label: 施策A, x: 0.2, y: 0.8 }
```

**費用などを円の大きさで見せる 2×2** — 点に `size` を書くと、点が円になり（面積が `size` に比例）、図が枠いっぱいの横長になります。短い番号は円の中に、入らない名前は円の横に書きます。

```diagram
type: quadrant
nodes: []
quadrant:
  xLow: 始めにくい
  xHigh: 始めやすい
  yLow: 効果が小さい
  yHigh: 効果が大きい
  q1: すぐに始める
  q2: 計画する
  q3: 見送る
  q4: 空いた時間で
  sizeLabel: 費用（万円）
  highlight: [すぐに始める]
  colors:
    - { name: すぐに始める, color: accent1 }
    - { name: 計画する, color: accent2 }
  points:
    - { label: "1", x: 0.86, y: 0.84, size: 300 }
    - { label: "2", x: 0.7, y: 0.65, size: 200 }
    - { label: "3", x: 0.22, y: 0.8, size: 3200 }
    - { label: "4", x: 0.68, y: 0.3, size: 80 }
    - { label: "5", x: 0.2, y: 0.25, size: 900 }
```

- `sizeLabel` は円の大きさの意味で、図の下に「円の大きさ：費用（万円）」と出ます。
- `highlight` に領域の名前を書くと、その領域を薄く塗り、ほかの円を薄くします。点の名前も書けます。
- `colors` は、領域か点の名前ごとの色です（`accent1`〜`accent6` か `"#RRGGBB"`）。色を書いた領域の円は、`highlight` の外でも薄くなりません。
- 点の名前は、その点の領域の中に書きます。長い名前は 2〜3 行にします。
- 円の大きさの差がとても大きいとき、いちばん小さい円は見える大きさ（直径 11pt ほど）で描きます。そのときは図の下に「（小さい円は実際より大きく表示）」と出ます。
- 円が図の外に出る位置の点は、円が収まる所まで内側に寄せて描きます。
- `highlight` と `colors` は、`size` の無い図でも使えます。

### pie — 円グラフ・ドーナツ

各ノードに正の数値 `value` を持たせます。値の比率で扇形が描かれます。

```diagram
type: pie
nodes:
  - { id: a, label: 国内, value: 60 }
  - { id: b, label: 海外, value: 40 }
```

`pie` に `style: doughnut` を書くとドーナツになります。`center` は中央に置く文字で、改行（`\n`）の後は小さく出ます。`highlight` に項目名を並べると、その項目だけ色を残します（円グラフでも使えます）。

```diagram
type: pie
pie:
  style: doughnut
  center: "144億円\n2025年度"
nodes:
  - { id: a, label: 国内, value: 72 }
  - { id: b, label: 海外, value: 56 }
  - { id: c, label: 新規, value: 16 }
```

### gantt — ガントチャート

`nodes: []` とし、`gantt` オブジェクトに `startDate` と `tasks` を書きます。`start` / `end` は `startDate` からの経過日数。`status` は `done` / `active` / `crit` / `milestone`。

```diagram
type: gantt
nodes: []
gantt:
  startDate: 2025-01-01
  tasks:
    - { name: 要件定義, section: 設計, start: 0,  end: 10, status: done }
    - { name: 実装,     section: 開発, start: 10, end: 30, status: active }
```

**報告書の計画の図（`style: roadmap`）** — 作業名を棒の中に書き、`section` を左の見出しに、年と半期・四半期・月を上の見出しにします。同じ `section` の重ならない作業は 1 行にまとまるので、何年もの計画でも文字が大きく出ます。節目（`milestone`）からは縦の点線が上へ伸びます。

```diagram
type: gantt
nodes: []
gantt:
  startDate: "2027-04-01"
  style: roadmap
  yearStart: 4
  tasks:
    - { name: Webに一本化, section: 受注, start: 0, end: 255 }
    - { name: 番号を統一, section: 受注, start: 273, end: 547 }
    - { name: 検品を2か所に, section: 工場, start: 182, end: 547 }
    - { name: 投資の判断, section: 節目, start: 365, end: 365, status: milestone }
```

- `yearStart` は年の始まりの月です。`4` なら「2027年度」、書かなければ 1 月始まりの「2027年」になります。
- `phases` を書くと、年度の見出しのすぐ下に段階の帯が出ます。`start` と `end` は作業と同じ日数で、年度の列と左右がそろいます。例：`phases: [{ name: 土台を整える, note: 1つの画面で注文, start: 0, end: 366 }]`
- `colors` で、作業か `section` の名前ごとに棒の色を決められます。段階の名前も使えます。例：`colors: [{ name: 工場, color: accent2 }]`。凡例は付かないので、まとまりの見出しで分からない色の意味は、図の近くに文で書いてください
- 棒に入らない名前は 2 行にし、それでも入らなければ棒の横に出します。色の凡例は、状態が 2 種類以上あるときだけ出ます。
- スライドのフォームでも、「作業名を棒の中に表示」で切り替えられます。

### journey — カスタマージャーニー

`nodes` は体験ステップ。`value` は満足度（1〜5）、`group` はセクション、`attributes` は関与するアクターです。

```diagram
type: journey
nodes:
  - { id: s1, label: 検索, value: 3, group: 発見, attributes: [ユーザー] }
  - { id: s2, label: 購入, value: 5, group: 転換, attributes: [ユーザー] }
```

### xychart — 棒・折れ線・面グラフ

`nodes: []` とし、`xychart` オブジェクトに軸ラベル・`categories`・`series` を書きます。各シリーズは `kind: bar`（棒）・`line`（折れ線）・`area`（面）。`values` は `categories` と同じ個数を並べます。

```diagram
type: xychart
nodes: []
xychart:
  xlabel: 四半期
  ylabel: 売上
  categories: [Q1, Q2, Q3, Q4]
  series:
    - { kind: bar, name: "2024", values: [10, 14, 13, 18] }
```

::: tip 棒と折れ線の混在
`series` に `kind: bar` と `kind: line` を混ぜれば、複合グラフ（実績を棒・目標を折れ線 など）が描けます。
:::

- 負の値の棒は、0 の線から下へ描きます。縦軸の範囲は値に合わせて自動で決まります。自分で決めるときは `ymin`／`ymax` を書きます。書いた範囲の外の値は端で切れて描かれ、レビューの `chart-value-outside-axis` で知らせます。
- 年などの数字は、引用符なしの `categories: [2023, 2024]` でも項目名になります。
- 数字にカンマは付けません（`1,200` ではなく `1200`）。カンマを含む項目名は `"1,000万円未満"` のように引用符で囲みます。`values` と `categories` の数が合わないと、レビューの `chart-data-mismatch` で知らせます。余った値は描きません。

#### 積み上げ・横棒・増減の内訳

グラフの形と見せ方は、`xychart` に次の項目を足して変えます。どれも省略できます。

| 項目 | 値 | 意味 |
| --- | --- | --- |
| `style` | `clustered`（既定）・`stacked`・`percent`・`waterfall` | 横に並べる・積み上げる・100% の内訳にする・増減の内訳（ウォーターフォール）にする |
| `horizontal` | `true` | 横棒にする。最初の項目が一番上に来る（棒だけのグラフ） |
| `labels` | `true` | 値を書く。`stacked` では棒ごとの合計も書く |
| `totals` | 項目名の並び | `waterfall` で、0 から立てる合計の棒 |
| `highlight` | 項目名か系列名の並び | 指定したものだけ色を残し、ほかを薄くする |

```diagram
type: xychart
nodes: []
xychart:
  ylabel: 億円
  style: stacked
  labels: true
  categories: [2023, 2024, 2025]
  series:
    - { kind: bar, name: 国内, values: [68, 70, 72] }
    - { kind: bar, name: 海外, values: [31, 42, 56] }
```

増減の内訳は、棒の系列を 1 つだけ書きます。合計の棒は `totals` に名前を挙げ、間の棒は増えた分を正、減った分を負の数で書きます。増えた分は緑、減った分は赤、合計はテンプレートの色になります。

```diagram
type: xychart
nodes: []
xychart:
  ylabel: 億円
  style: waterfall
  labels: true
  totals: [2024年度, 2025年度]
  categories: [2024年度, 増収, 原価改善, 人件費, 広告費, 2025年度]
  series:
    - { kind: bar, name: 営業利益, values: [50, 18, 9, -7, -5, 65] }
```

#### 2 つの目盛り・目標・伸び率・注釈

報告書のグラフでよく使う書き込みは、次の項目で足します。どれも省略でき、組み合わせて使えます。

| 項目 | 書き方 | 意味 |
| --- | --- | --- |
| `axis: right`（系列に書く） | `{ kind: line, axis: right, … }` と `ylabel2: 利益率（%）` | 単位の違う折れ線を、右の目盛りで読む。範囲は自動で決まり、`ymin2`・`ymax2` でも書ける |
| `legend: end` | | 折れ線の名前と最後の値を、凡例ではなく線の右端に書く |
| `lines` | `[{ value: 120, label: 目標 }]` | 目標や平均の高さに、横の点線を引く |
| `kind: target`（系列の種類） | `{ kind: target, name: 目標, values: [90, 85, 80] }` | 項目ごとの目標を、棒の上に短い印で示す |
| `growth` | `{}` か `{ from: 2022, to: 2026, label: 年平均 +15% }` | 最初の項目から最後の項目へ矢印を引き、伸び率を書く。言葉は `label` で変えられる |
| `notes` | `[{ at: 4月, text: 4月に値上げ }]` | 項目の値を指す短い注釈。`series` で系列も選べる |
| `table` | `[{ name: 伸び, values: ["+31%", "+4%"] }]` | 棒と同じ位置に、数字や文を並べる。横棒は右に列、縦棒は項目名の下に行。値は項目と同じ順に書く。`labels: true` のときは値の軸の数字を省く。`highlight` の項目は、棒から並びまで帯と太字で目立つ |
| `groups` | `[{ from: 値上げ, to: 新規店, label: 売上で +7 }]` | いくつかの棒を線でくくり、短い言葉を付ける |
| `colors` | `[{ name: 関西, color: accent2 }]` | 系列や項目（棒の系列が 1 つのとき）の色を決める。`accent1` から `accent6` か `"#RRGGBB"`。`accent2` は layout ブロックの `var(--accent2)` と同じ色なので、周りの文や別のページと色をそろえられる（テンプレートが同じ色を 2 度使っているときは、見分けられる濃さの違う色になり、同じ layout ブロックの文も同じ色になる）。円グラフ（`pie`）と散布図（`scatter`、系列の名前だけ）にも書ける |
| `style: range` | 棒の系列を 2 つ（低い値・高い値） | 価格帯や期間のように、0 から始まらない範囲の棒を描く |

```diagram
type: xychart
nodes: []
xychart:
  labels: true
  ylabel: 売上（億円）
  ylabel2: 利益率（%）
  categories: [2022, 2023, 2024, 2025, 2026]
  series:
    - { kind: bar, name: 売上, values: [82, 95, 110, 126, 144] }
    - { kind: line, axis: right, name: 利益率, values: [4.1, 4.8, 6.2, 7.5, 8.9] }
```

```diagram
type: xychart
nodes: []
xychart:
  labels: true
  highlight: [2026]
  growth: { label: 年平均 +15% }
  lines: [{ value: 120, label: 目標 }]
  categories: [2022, 2023, 2024, 2025, 2026]
  series:
    - { kind: bar, name: 売上, values: [82, 95, 110, 126, 144] }
```

棒と折れ線の数字がぶつかるときは、棒の中や線の下へ自動でよけます。

効かない指定や合わない数字は、レビューの `chart-setting` で知らせます。無い設定名（`stacked: true` など。正しくは `style: stacked`）も同じです。たとえば、折れ線があるのに `horizontal` を書いたとき、合計の棒が増減の和と違うとき、`highlight` の名前が見つからないときです。

### scatter — 散布図・バブルチャート

2 つの数の関係を点で描きます。`series` の `points` に、名前（`label`・省略可）と `x`・`y` を書きます。`size` を書くと、円の面積で 3 つ目の数を表すバブルチャートになります。

```diagram
type: scatter
nodes: []
scatter:
  xlabel: 市場成長率（%）
  ylabel: 利益率（%）
  sizeLabel: 売上
  highlight: [海外]
  series:
    - points:
        - { label: 国内, x: 2, y: 12, size: 72 }
        - { label: 海外, x: 14, y: 9, size: 56 }
        - { label: 新規, x: 22, y: 3, size: 16 }
```

- 種類で色を分けるときは、`series` を分けて `name` を付けます。
- `sizeLabel` は円の大きさの意味で、横軸の名前の後ろに出ます。`highlight` には点の名前か系列名を書きます。
- 軸の範囲は値に合わせて自動で決まります。自分で決めるときは `xmin`・`xmax`・`ymin`・`ymax` を書きます。

### radar — レーダーチャート

`nodes: []` とし、`radar` オブジェクトに `axes`（軸ラベル）・`max`（軸の最大値）・`series` を書きます。各シリーズの `values` は `axes` と同じ個数。

```diagram
type: radar
nodes: []
radar:
  axes: [速度, 品質, 価格, 対応]
  max: 5
  series:
    - { name: 自社, values: [4, 5, 3, 4] }
    - { name: 競合, values: [3, 3, 5, 2] }
```

::: tip PowerPoint のネイティブグラフで書き出す（`pie` / `xychart` / `scatter` / `radar`）
既定ではグラフも図形の集まりとして書き出され、プレビューと PPTX の見た目が一致します。アプリでは **📁 ファイル** の「グラフ」で
「編集できるグラフ」を選び、MCP では `export_pptx` に `charts: "native"` を渡すと、この 4 種は PowerPoint のネイティブグラフ（データ埋め込み）になり、受け手が
PowerPoint 上で「データの編集」から数値や色を直せます。ただしプレビュー・HTML 書き出し・`get_slide_image` は
図形描画のままなので、PowerPoint 上の見た目とは**近似**です（ネイティブグラフは PowerPoint が描きます）。
それ以外の図は従来どおり図形で出ます。0 を下回る `waterfall` と、折れ線を混ぜた `percent` も図形で出ます。
積み上げの合計と `waterfall` の値は、データの表の「合計」「値」の列に入っています。元の数値を直したら、この列も直してください。
`style: range` の表は「低い値」と「幅」（高い値との差）の 2 列です。目標の点線・伸び率の矢印・注釈は、グラフの中の図形として入ります。グラフと一緒に
動きますが、数字を直しても位置と言葉は変わりません。グラフをクリックしてから図形を選ぶと、動かしたり書き直したりできます。
:::

### kpi — KPI カード

`nodes: []` とし、`kpi` オブジェクトの `cards` に大きな数字タイルを並べます。`value` / `delta` は文字列（単位込みで可）、`trend` は `up` / `down`。

```diagram
type: kpi
nodes: []
kpi:
  cards:
    - { value: "¥1.2M", label: 月間売上, delta: "+12%", trend: up }
    - { value: "98%",   label: 稼働率,   delta: "-1%",  trend: down }
```

---

## `mermaid` フェンス — さらに 4 種

` ```mermaid ` に Mermaid 記法を書くと、Alledito が可能な範囲でネイティブ図に変換します。上の 13 種に加えて、**`mermaid` 経由でのみ**次の 4 種が使えます：

| 種類 | Mermaid 記法 |
|---|---|
| **class**（クラス図） | `classDiagram` |
| **state**（状態遷移図） | `stateDiagram-v2` |
| **ER**（ER 図） | `erDiagram` |
| **mindmap**（マインドマップ） | `mindmap` |

### flowchart の色と線

`flowchart` の色と線の指定も、そのまま図に反映します。

```mermaid
flowchart LR
  A[受付]:::hot ==> B[審査]
  B -.-> C[保留]
  B --- D[台帳]
  classDef hot fill:#f96,stroke:#930
  style D fill:#eef2ff,stroke:#36c,stroke-dasharray:5 5
  linkStyle 1 stroke:#c00
```

- 読み取るのは `classDef`・`class`・`:::`・`style`（`subgraph` の枠にも使えます）・`linkStyle` の、`fill`・`stroke`・`stroke-width`・`stroke-dasharray`・`color`・`font-weight` です。
- `==>` は太い線、`---` は矢じりの無い線になります。
- 線の形（曲線・直角）の指定と、`flowchart` 以外の図の `classDef` は反映しません。

### class — クラス図

属性・メソッドのコンパートメントと、継承・合成などの UML 関係を描きます。

```mermaid
classDiagram
  class User {
    +String name
    +login()
  }
  class Admin
  User <|-- Admin
```

### state — 状態遷移図

`[*]` を開始／終了の擬似状態として、状態間の遷移を描きます。

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Running: start
  Running --> [*]: stop
```

`state 名前 { … }` と書くと、中の状態を枠で囲みます。枠は何段でも重ねられ、枠そのものへの矢印も引けます。`direction LR` を先頭の近くに書くと、左から右へ並びます。

```mermaid
stateDiagram-v2
  [*] --> Active
  state Active {
    [*] --> Idle
    Idle --> Running: start
    Running --> Idle: stop
  }
  Active --> [*]
```

### ER — ER 図

エンティティと、crow's-foot 記法のカーディナリティ（1 対多など）を描きます。

```mermaid
erDiagram
  CUSTOMER ||--o{ ORDER : places
  ORDER ||--|{ LINE_ITEM : contains
```

### mindmap — マインドマップ

中心テーマから枝分かれする階層を描きます。

```mermaid
mindmap
  root((製品))
    品質
      不良率
      検査
    速度
    コスト
```

::: warning PPTX に変換できない Mermaid
`gitGraph` / `sankey` / `C4`（`C4Context` など）といった Mermaid は、Alledito のネイティブ図形にマッピングできないため **PPTX に描けません**。

これらを含むスライドは、既定では **PPTX 出力時に拒否されます**（無言で消えることはありません）。対応する図に置き換えてください：

- ネイティブ 13 種のいずれか（` ```diagram `）
- 変換可能な Mermaid（`class` / `state` / `ER` / `mindmap`、および 13 種に相当する記法）

詳細は [FAQ](/guide/faq) と[出力の制約](/guide/faq)を参照してください。
:::

---

## デザインの調整

図の**内容**（何を描くか）は Markdown（`diagram` / `mermaid` フェンス）で、**デザイン**（配置・向き・強調）は視覚エディタで調整します。この 2 層は独立しており、内容を書き換えてもデザインの意図は保たれます。

- **向き** — `direction: TB / LR / BT / RL`（ノード系）で全体の流れる方向を変えられます。Mermaid では `flowchart LR` のように書きます。狭い枠では、箱を細くして書いた向きを保ちます。それでも文字が読めない大きさになるときだけもう一方の向きで描き、課題の一覧に `diagram-turned` が出ます。`layout:` を書いた図は、向きを変えません。
- **色と線** — ノードの `style:`（`fill`・`border`・`border_width`・`border_dash`・`font_color`・`font_bold`）と、矢印の `style:`（`color`・`width`・`dash`・`arrow`）で指定します。`arrow: false` は矢じりの無い線です。書かなければテンプレートの色になります。スライドの入力画面の「箱の書式」「線の書式」でも変えられます。
- **グルーピング** — ノードに `group:` を付け、`groups:` に枠を定義すると、点線枠でまとめられます（最大 3 階層までネスト可）。
- **クラススタイル** — `classDefs:` に名前付きスタイル（塗り・枠・フォント）を定義し、ノードの `class:` から参照すると、複数ノードの見た目をまとめて指定できます。
- **手動配置** — プレビュー上でノードをドラッグ移動・リサイズすると、その結果が各ノードの `override`（絶対座標）として保存されます。

::: tip AI に任せる
図は「タイプを決める → そのタイプ専用の指示で生成」という二段構えで生成できます。狙った種類の図が出やすく、既存の図に対する自然言語での修正（「向きを縦→横に」「このノードを強調」など）も、採用ゲートで検証してから反映できます。→ [AI設定](/guide/ai-setup) / [MCP](/guide/mcp)
:::

---

## トラブルシューティング

**図が描画されない**
: `diagram` フェンスの YAML / JSON に構文エラーがある可能性があります。エディタが理由を表示するので、`type:` と、その種類の必須フィールド（本ページの各例）を確認してください。エッジが存在しないノード ID を参照している、ノード ID が重複している、といった参照エラーも検出されます。

**チャート系で「nodes がない」と言われる**
: `nodes` は常に必須です。`quadrant` / `gantt` / `xychart` / `radar` / `kpi` を描くときも、明示的に `nodes: []` と書いてください。

**Mermaid の図が PPTX にできない**
: `gitGraph` / `sankey` / `C4` は変換対象外です。上の警告のとおり、対応する図に置き換えてください。

関連ページ： [Markdown](/guide/markdown-authoring) ・ [テンプレート](/guide/templates) ・ [AI設定](/guide/ai-setup) ・ [FAQ](/guide/faq)
