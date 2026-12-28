# 入力サンプル集（手動テスト用）

SlideCraft をさまざまな入力で触って検証するためのサンプル。全ファイルは `parseMd` /
`structureManuscript` / `diagnoseDeck` で検証済み（`samples valid`）。

> **全機能デモ → [`sample-deck.md`](sample-deck.md)**（約30枚・全図表タイプ網羅／v0.2.0 まで
> 起動時に自動表示していたデッキ）。Draft に丸ごと貼り付けて「スライドにする」と、ネイティブ図・
> `mermaid`・表・多カラム・各種レイアウト・`<!-- note -->` スピーカーノート（「現状分析」
> スライド）・`<!-- section -->` 章タグ×2＋`<!-- toc -->` 自動導出目次を一度に試せます。

## 使い方

- **生原稿（`manuscript-*.md`）**：起動後 **📝 Draft** → モーダルで本文を貼り付け（または
  「📄 ファイルを開く」）→ **✨ 原稿を整形**（見出しごとにスライド化＋分割＋key-value→表を
  一気通貫）→ 帯の **整形レビュー** を確認 → **✓ スライドにする** で Edit へ。
  `Draft → 整形 → 診断 → 修復` の通しテスト。
- **構造化Markdown（`deck-*.md`）**：**📝 Draft** → 「📄 ファイルを開く」で読込 →（必要なら
  整形/レビュー）→ **✓ スライドにする**。Edit での図/表/レイアウト編集をテスト。
- **テンプレ切替**：ツールバーのテンプレ選択（MasterPicker）で内蔵 6 本（既定＝技術報告 スタンダード水色）を
  切り替えるか、「＋取込」で .pptx を取り込む。
  - [`templates/Midnight_Executive_30_TemplateOnly.pptx`](templates/README.md)（canonical 30 レイアウト。
    `deck-*.md` / `sample-deck.md` の `<!-- slide: Title.1Title.Single -->` 等のレイアウト指定はこの名前。
    内蔵テンプレでは同名が無いので自動選択に degrade する）
  - `tests/fixtures/templates/lrk-slides-velis_CC0.pptx`（**別マスター** = "alien" テンプレ検証・CC0）

## サンプル一覧

### 生原稿（raw prose・原稿を整形で構造化）

| ファイル | 想定 | 狙う機能 |
|---|---|---|
| `manuscript-01-business-proposal.md` | 事業/サービス提案書 | 長文プローズ→condense、期待効果の「ラベル:値」→表化(visualize) |
| `manuscript-02-tech-report.md` | 負荷試験/性能レポート | 数値指標・前後比較、「指標:値」多数 |
| `manuscript-03-howto-guide.md` | セットアップ/手順ガイド | プローズ＋番号付き手順（プロセス化の素材） |
| `manuscript-04-meeting-notes.md` | 議事録（雑多） | 疎/密が不均一な節の構造化＋診断 |
| `manuscript-05-sales-pitch.md` | 提案・ピッチ 14 枚（構造化済み・#580 目標デッキ A） | 内蔵「セールスピッチ Pitch」で `<!-- statement -->`・`<!-- quote -->`・ヒーロー数値・カード・テキスト＋画像・CTA 締めを確認（14 枚のまま・消失 0） |
| `manuscript-06-executive-brief.md` | 経営会議への意思決定依頼（10 枚・構造化済み） | エグゼクティブ テンプレ（#596）の目標デッキ：結論先出しの表紙・ステートメント・巨大 KPI・Ask 締め・密度診断（9 枚目は本文 4 行で density-target が 1 件） |
| `manuscript-07-campaign.md` | マーケ（キャンペーン）10 枚（構造化済み・#580 目標デッキ B をマーケ寄りに書き直し） | 内蔵「マーケ Campaign」（#598）で全面画像＋キャプション・色面の章扉・左キャプション｜右画像・2×2 グリッド・並置 2 枚・下寄せの締めを確認（10 枚のまま・消失 0） |

→ 整形すると各 5〜6 枚、💡提案が 4〜5 件出ます。

### 構造化Markdown（SlideCraft 形式・直接インポート）

| ファイル | 想定 | 狙う機能 |
|---|---|---|
| `deck-01-mixed-layouts.md` | 製品ピッチ（10枚） | Title/Section/Column/表/Closing＋flowchart/kpi/radar をレイアウト網羅 |
| `deck-02-diagrams.md` | 図解（7枚） | **flowchart×4＋sequence をネイティブ編集**（YAML/JSON/Mermaid 切替の動作確認） |
| `deck-03-report-charts.md` | 四半期レポート | KPIカード/radar/xychart/表 の報告グラフ |
| `deck-04-stress-edgecases.md` | 診断発火用 | **整形レビューを全レバー発火**（⚠5/💡4：溢れ/長文/key-value/タイトル無し） |
| `deck-05-report-form.md` | 報告書（7枚） | `manuscript-01` の**報告書版**。スタイル比較の基準デッキ（#597）。番号付き見出し・注記（※）・`Takeaway:`/`Source:`。`npx tsx scripts/style-metrics.ts samples/deck-05-report-form.md` で文字量・画像面積比・余白率・消失件数・自動分割を JSON 出力 |
| `deck-06-report-patterns.md` | 経営報告のページの型（12枚） | AI が `get_slide_pattern` で選ぶ型の見本。中身は `src/engine/slide-patterns.ts` と同じで、`tests/slide-patterns.test.ts` が一致と、内蔵 6 テンプレートでの指摘 0 件を見張る。直すときは両方を変える |

### 満杯原稿（`full/`・内蔵テンプレートごとに 1 本）

内蔵テンプレート 6 本それぞれの枠に、**プレビューで 1 行も切れない上限まで**文章を詰めた原稿（計 83 枚・内容はすべて架空）。溢れの指摘も出ない量です。
図・表・結合セル・赤丸・カード・手順・数値・引用・画像も入っています（画像はファイルに埋め込み済みで、別ファイルは要りません）。

1. 上部の 🎨 テンプレートで、下の表のテンプレートを選ぶ（**組み合わせを変えると溢れます**。溢れの表示や分割を試すときはわざと変える）。
2. **📝 Draft** → 「📄 ファイルを開く」で原稿を読み込む → **✓ スライドにする**（✨ 原稿を整形 は使わない）。

| ファイル | テンプレート | 枚数 | 内容 |
|---|---|---|---|
| `full/full-01-tech-report.md` | 技術報告 スタンダード水色 | 15 | 受発注基盤の更改の検証報告 |
| `full/full-02-handout.md` | 配布資料 公文書高密度 | 14 | 地域防災計画の見直しの住民説明会 |
| `full/full-03-magazine.md` | ビジュアルデッキ マガジン | 16 | 町の小さな本屋の特集記事 |
| `full/full-04-pitch.md` | セールスピッチ Pitch | 12 | 設備点検アプリの提案書 |
| `full/full-05-executive.md` | エグゼクティブ Executive | 11 | 物流網の再編を諮る経営会議資料 |
| `full/full-06-campaign.md` | マーケ Campaign | 15 | 秋の周遊キャンペーンの企画書 |

目次・章扉・表紙は、枠の性質上すいて見えます。レビューには読点や長い箇条書きへの助言が出ますが、文章を詰めた原稿なので想定どおりです。
「入れすぎ」と「すきすぎ」は `tests/full-samples.test.ts` が見張ります。テンプレートの枠を変えて落ちたら、原稿を新しい上限に合わせます。

## 注意（ネイティブ図の型）

ネイティブ `\`\`\`diagram` の有効 `type` は **flowchart / network / orgchart / sequence /
timeline / quadrant / pie / gantt / journey / xychart / radar / kpi**。
`class` / `state` / `er` / `mindmap` は **\`\`\`mermaid**（画像）側で記述する。
