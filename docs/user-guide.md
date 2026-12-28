# SlideCraft ユーザーガイド

> **最新の使い方は[ドキュメントサイト](https://zyuuryuu.github.io/slidecraft/)を見てください。** このファイルは初期の版のまとめで、v0.6.0 で加わった機能（フォーム編集・PDF と PNG の書き出し・内蔵テンプレート 6 種・AI アプリとの連携など）は載っていません。

**スライドマスターからデザインを受け継ぎ、これまでと変わらない編集のしやすさで、
人が作ったと見分けのつかないスライドを。** それが SlideCraft です。

Markdown で書いたスライドを、会社のテンプレート（PowerPoint の見た目）に流し込んで
`.pptx` を作るデスクトップアプリです。テキストは Markdown で書き、配置や装飾はテンプレートと
エンジンにまかせる——という分業で、フォントやレイアウトを崩さずに整ったスライドが作れます。

- **書く** — Markdown（見出し・箇条書き・表・図など）
- **見る／直す** — テンプレートの色・フォントを反映したプレビューで、内容とデザインを分けて手直し
- **出す** — 編集可能な図形で構成された `.pptx`、または遷移つきスタンダロン HTML

内蔵のオフライン AI（後述）や、上流の AI エージェント連携（MCP）にも対応します。

---

## 1. これは何か / インストール

### 動作環境と入手

配布インストーラを [Releases](https://github.com/zyuuryuu/slidecraft/releases) から入手します。

| OS | インストーラ | 手順 |
|---|---|---|
| Windows | `.msi` | ダウンロードして実行 |
| Linux | `.AppImage` / `.deb` | AppImage は実行権限を付けて起動、または deb を導入 |
| macOS | Homebrew cask 推奨 | 下記コマンド |

macOS は ad-hoc 署名（ノータライズなし）のため、**Homebrew tap 経由が最もクリーン**です：

```bash
brew install --cask zyuuryuu/slidecraft/slidecraft
```

`brew` はインストール時に quarantine 属性を剥がすので、初回起動の警告なしで開けます。
`.dmg` を直接ダウンロードした場合は、初回のみ右クリック →「開く」、または
`xattr -dr com.apple.quarantine /Applications/SlideCraft.app` を実行してください。

> ソースから動かす場合は Node.js 20+ と Rust 1.70+ が必要です（`npm install` → `npm run tauri dev`）。
> 通常のご利用では不要です。

---

## 2. 基本の流れ

1. **Draft（下書き）** — 起動して Markdown を入力（新規は Initialize モーダル、既存ファイルの読み込みも可）。
2. **スライドにする** — テンプレートを選び、Markdown を解析してスライド（デッキ）に変換。
   エンジンが各スライドに最適なレイアウトを自動選択し、テンプレートの装飾を適用します。
3. **視覚エディタで確認・調整** — 左のサムネイル一覧から各スライドを選び、見たままのプレビューで確認。
   スライドの追加・複製・削除・ドラッグ並べ替え、内容/デザインの二段階編集ができます。
4. **出力** — `.pptx`（PowerPoint）または スタンダロン HTML を書き出します。作業状態は
   `.scft` プロジェクトファイルとして保存・再開できます。

Markdown（入力）とデッキ（真実）は同じ内容を行き来できます。基本は視覚エディタが主面で、
Markdown はいつでも入力・書き出しに使えます。

---

## 3. Markdown 記法

SlideCraft は Markdown を「1 スライド分ずつ」のブロックに区切って解釈します。

### スライド区切り `---`

`---`（水平線）で 1 枚のスライドを区切ります。

```markdown
# 最初のスライド

- ポイント1
- ポイント2

---

# 次のスライド

本文テキスト。
```

本文の中に `---` という行そのものを書きたいときは `>---` と書きます。フォームの本文欄では `---` のまま入力できます
（Markdown では `>---` になります）。
閉じていない ` ``` ` も同じで、フォームに打つと Markdown では先頭に `>` が付きます。

### タイトル・サブタイトル・本文

- `# 見出し` → スライドのタイトル
- `## 見出し` または `> 引用` → サブタイトル。1 ページに `##` を 2 つ以上並べると、サブタイトルではなく本文の小見出しになる
- 箇条書き（`- ` / `* `）や段落 → 本文
- 番号付きリスト（`1. ` / `1) `）→ 自動番号の箇条書き（PowerPoint 側で番号を振るので、項目の追加・削除で番号が
  ずれない）。保存時は `1.` `2.` … の連番に正規化される。字下げでネスト（空白 2〜4 つかタブで 1 段・`- ` と同じ規約）
- `### 見出し` → グループ（カード/ステップ）内の小見出し
- `**太字**` / `*斜体*` / `~~取消線~~` → インライン装飾
- `` `コード` `` → 記号を除いた本文（等幅フォントの指定はしない＝マスタのフォントに従う）
- `[表示テキスト](https://…)` → 表示テキストがクリック可能なハイパーリンクになる（`http:` / `https:` /
  `mailto:` のみ。それ以外や `![…](…)` は記法のまま表示）
- 記法は入れ子にできない（`**[リンク](url)**` は太字になるが、内側のリンク記法は文字のまま表示される）

タイトルスライドでは `Category:` / `Date:` / `Footer:` の行がメタ情報として扱われます。
コンテンツスライドでは `Takeaway:`（そのスライドの結論 1 行）・`Source:`（データの出典）・`Kicker:`（タイトル上のカテゴリ行）の行が、テンプレートの結論帯・出典枠・Kicker 枠に入ります（枠が無いテンプレートでは、`Takeaway:` は題名の下・列の上・カードの下などの空いた所に、`Source:` は内容の下に出ます。置く所が無いときは、課題の一覧に警告が出ます。同梱テンプレートにはコンテンツ用の Kicker 枠はまだありません）。

```markdown
# 2026年 事業計画
> 第2四半期レビュー

Category: 経営会議
Date: 2026-07-07
```

### レイアウト指定（任意）

先頭行に `<!-- slide: レイアウト名 -->` を書くと、自動選択の代わりに特定レイアウトを使えます。
通常は省略して自動選択（`auto`）にまかせて構いません。

### GFM 表

標準的な GFM の表は、画像ではなく**ネイティブな PPTX 表**（編集可能なセル）になります。

```markdown
# 比較表

| 項目 | 旧プラン | 新プラン |
|------|---------|---------|
| 料金 | ¥1,000  | ¥800    |
| 容量 | 10 GB   | 30 GB   |
```

セル内でも本文と同じインライン記法（`**太字**`・`*斜体*`・`~~取消線~~`・`` `コード` ``・リンク）が使えます。

区切り行の `:-:` で列を中央に、`--:` で右に揃えます。表のすぐ下に `<!-- highlight: col=3 -->` と書くと、その列を薄い色で
目立たせます（行は `row=5`、セルは `cell=2,3`）。`col=3 bar` は数字の横に棒を、`cell=2,2:6,7 scale` は値に応じた濃淡を付けます。
セルに `◔` `◑` `◕` を書くと、塗り具合の違う円で評価を描きます。

セルに `<<` だけを書くと左のセルと、`^^` だけを書くと上のセルと結合します（例：`| 2025年 | << |`）。詳しくは
[Markdown 執筆ガイド](guide/markdown-authoring.md) の「セルの結合」を参照してください。

### 画像 `![alt](data:image...)`

画像は**データ URI（`data:image/...;base64,...`）のみ**が埋め込み画像になります。
リモート URL やローカルパス、`javascript:` などは安全のため画像化されず、本文テキストとして扱われます。
画像はプレビューにも HTML にも自動で入り、PPTX ではデコードされてメディアとして貼り込まれます。

```markdown
# ロゴ

![会社ロゴ](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA...)
```

画像行の末尾に `{x=…,y=…,w=…,h=…,fit=cover,ar=…,behind=1}` を付けると、
位置・サイズ・切り抜き（`cover`/`contain`）・最背面（`behind=1`）を指定できます
（視覚エディタ上でドラッグ移動・リサイズも可能で、その結果がこの属性として保存されます）。

`![alt]` の alt 文字列は画像直下に 1 行のキャプション（説明・出典）として描かれ、PPTX では画像の代替テキストにもなります。
キャプションが不要なら alt を空（`![](...)`）にします。

### 多カラム / KPI / ステップの区切りコメント

本文を複数の領域に分けたいときは、区切りコメントを使います。1 枚のスライド内で
`# タイトル` の後に区切りコメントを並べ、その間に各領域の内容を書きます。

| 区切り | 用途 |
|---|---|
| `<!-- col -->` | 横並びの複数カラム |
| `<!-- kpi -->` | KPI（大きな数字）タイル。見出しに名前、次の行に数字を書きます。名前が要らなければ、見出しに数字、次の行に説明でも構いません |
| `<!-- step -->` | プロセス／手順ステップ |
| `<!-- card -->` | カード |
| `<!-- compare -->` | 2 案の対比（比較レイアウトを自動選択） |
| `<!-- before -->` / `<!-- after -->` | 変化の前後（比較レイアウト＋中央の矢印＋Before/After ラベル） |

```markdown
# 3本柱

<!-- col -->
### 品質
- 不良率を半減

<!-- col -->
### 速度
- リードタイム短縮

<!-- col -->
### コスト
- 原価 10% 削減
```

各カラムには本文の代わりに図（後述の `diagram`/`mermaid` フェンス）を置くこともできます。

### スピーカーノート `<!-- note -->`

`<!-- note -->` を単独行で置くと、そこから**スライド末尾（次の `---`）まで**がスピーカーノートになります。
本文は素の Markdown（複数行・箇条書き・強調可）で、スライド面には表示されません。
PPTX では PowerPoint のネイティブなノートペインに入り、HTML では `n` キーで表示を切り替えられます。

```markdown
# 提案の骨子

- 結論だけを載せる

<!-- note -->
口頭で補足する背景・出典・想定問答をここに書く。
```

### 章と目次 `<!-- section -->` / `<!-- toc -->`

章にしたいスライド（章扉）のブロックに `<!-- section -->` を単独行で置くと章境界の宣言になります（章名は `#` 見出しのまま）。
`<!-- toc -->` だけのブロックは目次スライドになり、内容（章番号＋章名）は section タグ付きスライドから常に自動導出されます（手編集不可・章名変更に自動追随）。

```markdown
<!-- toc -->

---

<!-- section -->
# 現状分析
```

### コードフェンス

` ``` ` で囲んだブロックは用途で扱いが変わります。

- ` ```diagram ` … DiagramSpec（YAML/JSON）でネイティブ図を描く（第4章）
- ` ```mermaid ` … Mermaid 記法で図を描く（変換可能なものはネイティブ図に）
- ` ```layout ` … カード・アイコン付きの並び・番号付きの手順などを、HTML/CSS の安全な部分集合で書く（下の「layout ブロック」）
- それ以外（` ```yaml ` / ` ```python ` / ` ``` ` など）… 等幅フォントのコード／ログとして表示

### layout ブロック ` ```layout `

本文の枠の中に、カードやアイコンの並びを組みます。PowerPoint では角丸の四角・テキストボックス・アイコンの図形になり、そのまま編集できます。

```layout
<div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:24px">
  <div style="background:color-mix(in srgb, var(--accent1) 12%, var(--bg1)); border-radius:12px; padding:24px; display:flex; flex-direction:column; gap:12px">
    <icon name="rocket" style="color:var(--accent1); width:56px"/>
    <h3>速く作る</h3>
    <p>原稿から数分でスライドに</p>
  </div>
  <!-- 同じ形のカードをあと 2 つ -->
</div>
```

- 使えるタグ：`div`・`h1`〜`h3`（見出しの書体）・`p`（本文の書体）・`<icon name="…"/>`（[lucide](https://lucide.dev) のアイコン名。使える名前は AI 向けガイドに一覧があります）。
- 画像：`<img src="data:image/png;base64,…" alt="…" style="width:220px; height:220px; object-fit:cover; border-radius:50%"/>`。PNG・JPEG・GIF・WebP・BMP のデータ URI だけ使えます。`object-fit` は `cover`（枠いっぱいに切り抜き）か `contain`（全体を収める・既定）、`border-radius` で角丸、`50%` で円形に切り抜きます。
- 簡単な図：`<svg viewBox="0 0 300 60">` の中に `rect`・`circle`・`ellipse`・`line`・`polyline`・`polygon`・`path` を書けます。`fill`・`stroke` はテーマ色か `none`、`stroke-width` は viewBox の単位です。PowerPoint では図形 1 つずつになり、編集できます。
- 図の中の文字：`<svg>` の中に `<text x="500" y="210" text-anchor="middle" dominant-baseline="middle" font-size="24">会員証</text>` と書きます。`font-size` は viewBox の単位（図と一緒に伸び縮みします）か `small`〜`xx-large`（テンプレの本文に合わせた大きさ）です。自動では折り返しません。行を分けるには `<tspan x="500" dy="1.3em">…</tspan>` を使います。`fill` を書かなければ、下の図形の上で読める色（濃い色か白）になります。
- 透ける塗り・破線・矢印：`fill-opacity="0.35"`、`stroke-dasharray="6 4"`、`marker-end="arrow"`（始まり側は `marker-start`、丸は `dot`）。破線と矢印は PowerPoint の線の種類と矢印になり、PowerPoint でそのまま変えられます。循環・中心と周り・じょうご・重なり・引き出し線などを描けます。
- 図の文字と、図形ごとの色・線・矢印・位置は、スライドのフォームの「図の部品」でも直せます。
- 一部だけ強調：見出しや段落の中で `<strong>`（太字）・`<em>`（斜体）・`<span style="color:var(--accent2)">`（色）を使えます。例：`<p>本文の<strong>一部</strong>だけ</p>`。PowerPoint では同じ段落の中の書式違いの文字になります。
- 見出し・段落はそれぞれ PowerPoint の 1 つの段落になります。PowerPoint で文字を直すと折り返しも流れ直します（プレビューの行の切れ目は見積もりなので、英文では PowerPoint と少しずれることがあります）。
- 使える CSS：`display`（flex / grid / block）・`flex-direction`・`flex`・`grid-template-columns`・`gap`・`padding`・`align-items`・`justify-content`・`width`・`height`・`background`・`border`・`border-radius`・`color`・`font-size`（small〜xxx-large・4em・5em・6em）・`font-weight`・`text-align`・`object-fit`。長さは 1280×720 のスライドに対する px です。`width` と `height` には `100%` も書けます。
- 大きな数字：文字の大きさは本文の倍数で、`1.5em` は 1.5 倍、`xx-large` は 2 倍、`xxx-large` は 3 倍、`4em`・`5em`・`6em` は 4〜6 倍です。3 倍以上は 1 枚の主役になる短い数字に使います。幅が足りないときは、1 行に収まるまで 2 倍を下限に小さくなります。例：`<h1 style="font-size:4em; color:var(--accent1)">89%</h1>`。
- 余った高さを使う：いちばん外の `div` に `flex:1` か `height:100%` を書くと、本文の枠の下端まで伸びます。`grid` の行は、余った高さを等しく分け合います。伸びたカードの中身は `justify-content:center` で上下の中央に置けます。
- 色はテンプレのテーマ色だけです：`var(--accent1)`〜`var(--accent6)`・`var(--tx1)`・`var(--tx2)`・`var(--bg1)`・`var(--bg2)`。控えめな面の色は `color-mix(in srgb, var(--accent1) 12%, var(--bg1))` で作ります（明るいテンプレートでは淡い色、暗いテンプレートでは暗い色になります）。いつも明るくするなら `… 40%, white)`、濃くするなら `… 70%, black)` で作ります。PowerPoint にはテーマ色（淡い色・濃い色は明るさの調整つき）として入るので、PowerPoint で配色を替えると一緒に変わります。`#ff0000` のような色や、テーマ色どうしを混ぜた色は使えません。
- 使えないものは無視され、診断に「layout ブロック: …」と出ます。枠や図形からのはみ出し・10pt 未満の文字・図の文字の重なり・読みにくい配色も診断に出ます。

---

## 4. 図（ダイアグラム）

図の描き方は 2 通りあります。

### 4-1. `diagram` フェンス — ネイティブ13種

` ```diagram ` に **DiagramSpec**（`type:` を持つ YAML または JSON）を書きます。
これらは PPTX 上でも編集可能なネイティブ図形として出力されます（ラスタライズ不要）。

著作できるネイティブ図は次の **13 種**です（`type` に指定）：

`flowchart`（フローチャート）・`network`（ネットワーク図）・`orgchart`（組織図）・
`sequence`（シーケンス図）・`timeline`（タイムライン）・`quadrant`（四象限マトリクス）・
`pie`（円グラフ・ドーナツ）・`gantt`（ガントチャート）・`journey`（カスタマージャーニー）・
`xychart`（棒・折れ線・面グラフ）・`scatter`（散布図・バブル）・`radar`（レーダーチャート）・`kpi`（KPIカード）。

各タイプの短い例：

**flowchart**（箱と矢印）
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

**network**（アイコン付きノード）
```diagram
type: network
nodes:
  - { id: web, label: Web, icon: server }
  - { id: db,  label: DB,  icon: database }
edges:
  - { from: web, to: db }
```

**orgchart**（階層・レポートライン）
```diagram
type: orgchart
direction: TB
nodes:
  - { id: ceo, label: CEO }
  - { id: cto, label: CTO }
edges:
  - { from: ceo, to: cto }
```

**sequence**（時系列のメッセージ交換）
```diagram
type: sequence
nodes:
  - { id: u, label: User }
  - { id: s, label: Server }
edges:
  - { from: u, to: s, label: request }
  - { from: s, to: u, label: response }
```

**timeline**（年表・ロードマップ）
```diagram
type: timeline
nodes:
  - { id: p1, label: 2023 企画, group: Phase 1 }
  - { id: p2, label: 2024 開発, group: Phase 1 }
  - { id: p3, label: 2025 公開, group: Phase 2 }
```

**quadrant**（2×2 マトリクス）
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

**pie**（構成比）
```diagram
type: pie
title: 構成比
nodes:
  - { id: a, label: 国内, value: 60 }
  - { id: b, label: 海外, value: 40 }
```

**gantt**（スケジュール）
```diagram
type: gantt
nodes: []
gantt:
  startDate: 2025-01-01
  tasks:
    - { name: 要件定義, section: 設計, start: 0,  end: 10, status: done }
    - { name: 実装,     section: 開発, start: 10, end: 30, status: active }
```

**journey**（満足度つき体験ステップ）
```diagram
type: journey
nodes:
  - { id: s1, label: 検索, value: 3, group: 発見, attributes: [ユーザー] }
  - { id: s2, label: 購入, value: 5, group: 転換, attributes: [ユーザー] }
```

**xychart**（棒/折れ線グラフ）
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

**radar**（多軸比較）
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

**kpi**（大きな数字のタイル）
```diagram
type: kpi
nodes: []
kpi:
  cards:
    - { value: "¥1.2M", label: 月間売上, delta: "+12%", trend: up }
    - { value: "98%",   label: 稼働率,   delta: "-1%",  trend: down }
```

### 4-2. `mermaid` フェンス — さらに 4 種

` ```mermaid ` に Mermaid 記法を書くと、SlideCraft が可能な範囲でネイティブ図に変換します。
上の 13 種に加えて、**`mermaid` 経由でのみ**次の 4 種が使えます：

**class**（クラス図）・**state**（状態遷移図）・**ER**（ER 図）・**mindmap**（マインドマップ）。

```mermaid
classDiagram
  class User {
    +String name
    +login()
  }
  class Admin
  User <|-- Admin
```

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Running: start
  Running --> [*]: stop
```

> **重要な制約**：`gitGraph` / `sankey` / `C4` などの Mermaid は PPTX に変換できません。
> これらは PPTX 出力時に拒否されます（無言で消えることはありません）。第8章も参照してください。

---

## 5. 二段階編集（内容とデザイン）

SlideCraft の編集は 2 つの層に分かれています。

- **内容（コンテンツ）＝ Markdown** — スライドの中身（見出し・箇条書き・表・図）を Markdown で編集します。
  「このスライドを丸ごと」の単位で、テキストも図も同じ Markdown で扱います。
- **デザイン（配置）＝ 空間的な意図** — 図やスライドの空間的なレイアウトの意図を指定し、
  エンジンが実際の座標に落とし込みます。たとえば「テキストを左・図を右」「このノードを強調」
  「図の向きを縦→横に」といった意図を、フォントやテンプレートを崩さずに反映します。

この 2 層は独立しています。内容を書き換えてもデザインの意図は保たれ、逆も同様です。
どちらの層も AI に手伝わせることができます（第7章）。

---

## 6. テンプレート

テンプレートはスライドの見た目（配色・フォント・レイアウト）の源です。デスクトップ版では、
取り込んだ／作成したテンプレートは永続保存され、次回以降も選べます。

### 既存テンプレートの取り込み（.pptx）

手元の `.pptx`（会社標準など）を読み込むと、その色・フォント・装飾がスライドに適用されます。

### 壊れたテンプレートの修復取り込み

タイトル枠や本文枠の役割が壊れている `.pptx` は、そのままでは正しく流し込めません。
SlideCraft は取り込み時に診断し、「整形して取り込む」（最小限の修復オファー）で救済します。
枠の役割を補って受け入れられる形に直してから登録します。

### テンプレートの新規作成

配色（9 色パレット）とフォントを選ぶだけで、ゼロから新しいテンプレート PPTX を生成・登録できます。
作成モーダルでは次が可能です：

- **配色・フォントの選択** — 手動で選ぶか、✨ で AI に自然言語から提案させる（コントラストは自動補正）
- **レイアウトのサブセット選択** — 30 種のうち必要なレイアウトだけを含める
- **カスタムレイアウト** — レイアウトエディタで独自のレイアウトを組む
- **ライブプレビュー** — 設定を変えるたびに実際の描画で結果が即座に反映される

---

## 7. 内蔵オフライン AI

SlideCraft はデスクトップ版に**オフラインで動く AI**（llamafile サイドカー）を内蔵しています。
クラウドに送信せず、手元のマシンだけで生成・編集の補助が受けられます。

### 有効化と初回モデル自動ダウンロード

1. 設定で内蔵 AI を有効化します（デスクトップ版では内蔵オフライン AI が既定の提供元です）。
2. 初回に、環境（RAM・CPU コア数）に応じたモデルが**自動ダウンロード**されます：
   - **Small ティア** — Phi-3.5-mini 3.8B（約 2.4 GB）… 控えめな環境向けの安全な下限
   - **Balanced ティア** — Granite 4.1 8B（約 5 GB）… 余裕のある環境向け（編集の指示追従が安定）
3. ダウンロードは一度だけです。以後はローカルのモデルで動きます。

生成時に AI は自動起動し、使い終わったら「停止」ボタンでメモリを解放できます（起動で UI は固まりません）。

### 生成・編集の使い方

- **生成** — Draft の Markdown 作成や、図（DiagramSpec）の生成に AI を使えます。図は「タイプを決める →
  そのタイプ専用の指示で生成」という二段構えで、狙った種類の図が出やすくなっています。
- **編集** — 既存スライド 1 枚や、複数選択・デッキ全体に対して自然言語で修正を依頼できます。
  AI の出力はそのまま反映せず、**採用ゲート**で検証してから accept/reject を選べます（差分ビューで確認）。
  必要に応じて複数候補を出して選ぶ（best-of-N）こともできます。
- **ローカルモデル限定モード** — 上級設定に、GUI → LLM の送信をローカルモデルに限定するトグルがあります。

---

## 8. 出力

### PPTX（PowerPoint）

`.pptx` として書き出します。図・表は**編集可能なネイティブ図形**として出力されるため、
PowerPoint 側でそのまま手直しできます（画像として貼り付けられるわけではありません）。
テンプレートの色・フォント・レイアウトはそのまま維持されます。

### スタンダロン HTML

単一の HTML ファイルとして書き出せます。外部依存のない自己完結ファイルで、
リッチなスライド遷移・オーバービュー（一覧）グリッド・遷移方式の選択に対応します。
印刷すると 1 スライド＝1 ページになります。

### 出力時の制約（非対応 Mermaid）

変換可能な Mermaid は自動でネイティブ図になりますが、**`gitGraph` / `sankey` / `C4` などの
変換不能な Mermaid は PPTX に描けません**。無言で消えることはなく、既定では出力が拒否されます。
これらを含むスライドは、対応する図（`diagram` の 13 種、または変換可能な Mermaid）に置き換えてください。

---

## 9. 困ったとき（FAQ）

**Q. 画像が本文テキストとして表示され、画像にならない。**
A. 画像はデータ URI（`data:image/...;base64,...`）のみが画像化されます。リモート URL やローカルパスは
安全のため画像化されません。データ URI に変換して埋め込んでください。

**Q. 図が描画されない。**
A. `diagram` フェンスの YAML/JSON に構文エラーがあると描画されません。エディタが理由を表示するので、
`type:` と必須フィールド（第4章の各例）を確認してください。

**Q. Mermaid の図が出ない／PPTX にできない。**
A. `gitGraph` / `sankey` / `C4` など変換不能な種類です。第8章の通り、対応する図に置き換えてください。
`class` / `state` / `ER` / `mindmap` は `mermaid` フェンスから利用できます。

**Q. macOS で「壊れている」と出て開けない。**
A. ad-hoc 署名のためです。第1章の手順（Homebrew cask、または右クリック →「開く」／`xattr` 実行）で解決します。

**Q. 本文がスライドからあふれる／フォントが小さくなる。**
A. スライドは自動では増えず、課題の一覧で「収まらない」と知らせます。`---` で 2 枚に分けるか、
AI/手動で内容を要約する、表に変換するなどで直します。

**Q. AI エージェント（Claude Desktop / Claude Code など）から使いたい。**
A. `slidecraft serve`（stdio MCP サーバ）で連携できます。接続方法とツール一覧は
[docs/mcp-server.md](mcp-server.md) を参照してください。

### ライセンス

SlideCraft は **Apache License 2.0** で提供されます。第三者コンポーネント・同梱バイナリ・
実行時にダウンロードする AI モデル重みの帰属表示は、リポジトリの `NOTICE` /
`THIRD-PARTY-NOTICES.md` を参照してください。