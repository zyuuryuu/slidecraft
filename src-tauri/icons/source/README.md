# アプリアイコンの元データ

このフォルダの SVG が、`src-tauri/icons/` のすべての PNG・`.icns`・`.ico` と `public/favicon.svg` の元です。
アイコンを変えるときはここの SVG を直し、下のコマンドで作り直します（手で PNG を描き替えない）。

| ファイル | 用途 |
| --- | --- |
| `app-icon.svg` | macOS（`.icns`）・Linux（PNG）・`icon.png`（`.mcpb` 同梱）・モバイル。1024 の画面に 824 の角丸四角を置く macOS の枠（余白 100）に合わせてある |
| `app-icon-fullbleed.svg` | Windows（`.ico`・`Square*Logo.png`・`StoreLogo.png`）と `public/favicon.svg`。同じ絵を余白なしに拡大したもの。Windows は角丸の型抜きをしないので、余白があると小さいサイズで絵が小さくなる |

## 作り直し方

```bash
npx tauri icon src-tauri/icons/source/app-icon.svg -o src-tauri/icons
npx tauri icon src-tauri/icons/source/app-icon-fullbleed.svg -o /tmp/fb
cp /tmp/fb/icon.ico /tmp/fb/Square*Logo.png /tmp/fb/StoreLogo.png src-tauri/icons/
cp src-tauri/icons/source/app-icon-fullbleed.svg public/favicon.svg
```

`tauri icon` は既存の開発依存 `@tauri-apps/cli` に含まれる。

## デザインの意図

原稿の行（左の 3 本）がテンプレートの枠（白いスライド）に流れ込む絵。SlideCraft の芯である
「原稿から、会社テンプレートの固定レイアウトのスライドを作る」を表す。3 案から選んだ経緯は PR を参照
（ADR-0041 D5）。
