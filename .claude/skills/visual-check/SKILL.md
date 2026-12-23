---
name: visual-check
description: 画面・スライド画像・PPTX 出力の見た目を確認するとき、スクショを毎回見る前に使う。構造テキスト→画素差分→（OCR）→変化した部分だけの切り出し、の安い順に確認し、トークン消費を記録する。
---

# 見た目の確認を安い順に行う（visual-check）

スクショを毎回 AI に見せると 1 枚あたり約 1,200 トークン（1280×720 の場合）かかる。多くの確認は
「前と同じか」「どこが変わったか」が分かれば足りるので、次の順に進め、**画像は変わった部分だけ**見る。

| 段 | やること | AI のトークン | 道具 |
| --- | --- | --- | --- |
| 1 | 構造をテキストで読む（PPTX の XML、画面のアクセシビリティ情報） | テキスト数十〜数百 | `vcheck` |
| 2 | 正解画像（baseline）と画素で比べる（AI を使わない） | 0 | `vcheck`（Playwright の canvas） |
| 3 | 構造が取れない部分の文字を OCR で読む | 0 | `tesseract`（入っている場合だけ） |
| 4 | 変わった領域だけを切り出し・縮小した画像を見る | 数十〜数百 | `vcheck` が書き出す PNG |

## 使い方

前提：Node 20 以上と `@playwright/test`（このリポジトリは開発依存に入っている）。ブラウザは
`VCHECK_BROWSER`（実行ファイルのパス）→ Playwright の Chromium → システムの Chrome の順に探す。

```bash
# 画面：最初の 1 回は baseline を保存する（保存した PNG を 1 回だけ開いて正しいことを確かめる）
node scripts/visual-check/vcheck.mjs ui http://localhost:5173/ --name editor \
  --setup scripts/visual-check/recipes/slidecraft-sample.mjs
# 変更後：同じコマンド。出力を読み、LOOK のときだけ列挙された PNG を開く
node scripts/visual-check/vcheck.mjs ui http://localhost:5173/ --name editor \
  --setup scripts/visual-check/recipes/slidecraft-sample.mjs

# PPTX：構造と規則チェック（描画なし）。--render で LibreOffice による画像比較も行う
node scripts/visual-check/vcheck.mjs pptx out/deck.pptx --name deck [--render]

# これまでの確認で使ったトークンと「毎回スクショを見た場合」の比較
node scripts/visual-check/vcheck.mjs report

# 同梱テンプレ × samples/ の全組み合わせに PPTX の規則をかける（約 6 秒・画像なし）。
# テンプレや配置を変えた PR の確認に。--templates / --samples で絞る、--json で機械向け
npx -y tsx scripts/visual-check/sweep.ts [--templates 技術報告] [--samples deck-01] [--out sweep.md]

# プレビュー（get_slide_image と同じ HTML）と書き出した PPTX の文字枠を突き合わせる（全組み合わせで数分）
npx -y tsx scripts/visual-check/preview-vs-pptx.ts [--templates …] [--samples …] [--tol 0.1] [--dump <スライド番号>]
```

- `sweep` の各行の `[diag: …]` は、同じスライドに get_deck_issues の診断が出ているかどうか。
  `[diag]` が無い指摘は「アプリが黙っている問題」の候補なので、段 4（そこだけ描画して切り出し）で確かめてから Issue にする。
- `preview-vs-pptx` の判定：`BOX_MISMATCH`（同じ文字の枠がずれている。図の SVG 文字は PPTX の枠の内側にあれば一致）、
  `ONLY_PREVIEW` / `ONLY_PPTX`（片方にしかない文字）、`OVERFLOW_PREVIEW_ONLY`（プレビューでははみ出し、PPTX の推定では収まる）、
  `OVERFLOW_PPTX_ONLY`（その逆）。どれも「見え方の食い違い」で、どちらが正しいかは描画して確かめる。

- 状態は `.vcheck/`（`--dir` で変更）に置く：`baseline/`（正解）、`out/<name>/`（切り出し）、`ledger.jsonl`（記録）。
- 意図した変更のあとは `--update` で baseline を取り直し、新しい baseline を 1 回だけ開いて確かめる。
- `--setup <recipe.mjs>` は「その画面にたどり着く操作」を書いたファイル（`export default async (page) => {}`）。
  確認したい画面ごとに `scripts/visual-check/recipes/` に足す。`--storage k=v` は起動前に localStorage を入れる。
- 毎回変わる部分（時刻・乱数）は `--mask <css>` で塗りつぶす。アニメーションと点滅カーソルは自動で止める。

## 出力の読み方（判定）

| 判定 | 意味 | 次にすること |
| --- | --- | --- |
| `PASS` | 構造も画素も baseline と同じ | 画像は見ない。終わり |
| `STRUCT` | 構造だけ変わった（画素は同じ、または描画なし） | テキストの差分を読んで意図どおりか判断 |
| `FINDINGS` | baseline と同じだが規則に引っかかる | 規則の指摘を読む（既存の問題の可能性） |
| `LOOK` | 画素が変わった | 列挙された切り出し PNG だけを開く（上／左が baseline、下／右が今回） |
| `BASELINE` | baseline を作った | 保存した画像を 1 回だけ開いて正しいことを確かめる |

終了コードは PASS/BASELINE が 0、それ以外が 1、使い方の誤りが 2。

PPTX の規則（しきい値は `scripts/visual-check/lib/pptx-checks.mjs` の `RULES`）：
`OFF_SLIDE`（スライドからはみ出し）、`OVERLAP`（文字と他の要素が小さい方の面積の 5% 以上重なる）、
`SMALL_FONT`（本文 10pt 未満・図の中 8pt 未満、スライドごとに 1 行）、`TEXT_OVERFLOW_EST`（文字量からの推定で枠の 115% 以上。
文字サイズがスライドに無いときはレイアウト→マスターから引き継いだサイズで推定。推定なので最終判断は段 4 で）、
`LOW_CONTRAST`（文字色と背景のコントラスト比 3:1 未満。背景がグラデーションなら最も読みにくい色で判定し、画像など色が分からない背景と、文字色を書いていない（レイアウトから引き継ぐ）文字は判定しない。0 件でも「全部読める」の証明ではない）、`EMPTY_PLACEHOLDER`、`NO_TEXT`。

## 守ること

- **段 1・2 で済むときは画像を開かない**。`PASS` なのに念のためスクショを見るのは、この手順の目的に反する。
- 切り出しで判断できないとき（周りの文脈が要る等）だけ、全体のスクショを 1 回見る。そのときは理由を報告に書く。
- LibreOffice の描画は PowerPoint と同じではない。`--render` は**自分たちの出力の前後比較**に使い、見た目の絶対的な正しさの判断には使わない。
- OCR（段 3）は `tesseract` が既に入っている環境だけで動く。入れるのは新しいソフトの導入にあたるので、オーナーの承認を取ってから。
- 結果を報告するときは `vcheck report` の数字（確認回数・使ったトークン・毎回スクショの場合のトークン）を添える。
  テキストのトークン数は推定値（日本語 1 文字 ≈ 1、その他 4 文字 ≈ 1）、画像は `ceil(幅/28)×ceil(高さ/28)`
  （長辺 2576px・4784 トークンの上限つき）で数えている。

## 位置づけ

SlideCraft 専用の道具として育てる（2026-12-19 オーナー方針：他プロジェクトとの手順の共通化はしない）。
SlideCraft の確認に合わせて、しきい値・レシピ・確認対象を自由に変えてよい。
