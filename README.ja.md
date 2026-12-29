<p align="right">
  <kbd><b>日本語</b></kbd>
  <a href="README.md"><kbd>English</kbd></a>
</p>

# Alledito

**テンプレートは変えない。編集は変わらない。仕上がりだけ、人が作ったように。**
あなたの会社のスライドマスターからデザインを受け継ぎ、いつものデッキ編集のまま、図も表も
**編集可能な PPTX** として——人が一枚ずつ作り込んだと見分けのつかないスライドに仕上げます。

> 📖 使い方は **[ドキュメントサイト](https://zyuuryuu.github.io/slidecraft/)** へ —
> [インストール](https://zyuuryuu.github.io/slidecraft/guide/installation.html)・
> [スターター](https://zyuuryuu.github.io/slidecraft/guide/getting-started.html)・
> [Markdown](https://zyuuryuu.github.io/slidecraft/guide/markdown-authoring.html)・
> [図](https://zyuuryuu.github.io/slidecraft/guide/diagrams.html)・
> [AI設定](https://zyuuryuu.github.io/slidecraft/guide/ai-setup.html)・
> [MCP](https://zyuuryuu.github.io/slidecraft/guide/mcp.html)・
> [FAQ](https://zyuuryuu.github.io/slidecraft/guide/faq.html)

Tauri v2 + React + TypeScript で構築。**Apache-2.0**。v0.6.0 までの名前は SlideCraft です（[上書きの手順](https://zyuuryuu.github.io/slidecraft/guide/installation.html#from-slidecraft)）。SlideCraft は開発コードネームとして、リポジトリと内部の名前に残しています。

## なぜ Alledito か

「Markdown でスライドを書く」ツールは他にもあります。Alledito が違うのは、**あなたの会社のスライドマスターをそのまま受け継ぎ、人が作ったと見分けのつかない仕上がりで、編集可能な本物の PowerPoint を、最小の計算量で作る**ところです。

- 🎯 **テンプレに流し込む、崩さない** — 既存 `.pptx` テンプレのプレースホルダに Markdown を流し込む。フォント・配色・レイアウト・マスター装飾はそのまま。
- ✏️ **画像じゃない、編集できる図形** — 図・表・ダイアグラムは**ネイティブな PPTX シェイプ**として出力。受け取った人が PowerPoint でそのまま手直しできます。
- 🧠 **配置は決定論エンジンが整える** — レイアウトはテンプレの役割から自動選択（**どんなマスターでも動く**）、本文は容量内に収め、入りきらない分は切らずに警告で知らせ、配色はコントラスト保証。
- ⚡ **計算量は必要最小限、品質は保証** — 整形・配置・検証を決定論エンジンが担うので、AI に必要なのは Markdown を書くことだけ。**小さなローカルモデルで足り、トークンも最小**。AI 出力は適用前に採用ゲートで検証（*harness over model*）。
- 👁 **プレビュー＝出力** — プレビュー・PPTX・HTML が**同じ描画エンジン**を共有。「プレビューと本番が違った」がありません。
- 📊 **13 種のネイティブ図＋Mermaid** — フローチャート・ガント・KPI・レーダー…を数行の YAML から編集可能な図形で。
- 🎨 **用途別の内蔵テンプレート 6 種** — 技術報告・配布資料・マガジン・セールスピッチ・エグゼクティブ・マーケ。手元にテンプレートが無くても始められます。
- 📝 **フォームで手直し** — 表はマス目、KPI・手順・カード・比較は項目ごとの欄。Markdown を書かずに直せます。
- 🤖 **いつもの AI アプリと作る** — Claude・GitHub Copilot・Cursor などを確認 1 回で接続（[MCP](https://zyuuryuu.github.io/slidecraft/guide/mcp.html)）。AI が変えたところは 1 件ずつ確かめて戻せます。
- 📤 **PPTX・PDF・PNG・HTML に書き出し** — PDF と PNG は、お使いの Google Chrome か Microsoft Edge で作ります。
- 🔒 **ローカルファースト** — デスクトップアプリ。クラウドに送りたくない資料には、内蔵オフライン AI（llamafile）を使えます。

## インストール

### エンドユーザ（配布版）

- **macOS（Apple Silicon）** — Homebrew tap 経由が最もクリーンです（`brew` が quarantine を剥がすので、ad-hoc 署名でも初回警告なしで開けます）:

  ```bash
  brew install --cask zyuuryuu/slidecraft/alledito
  ```

  直接 `.dmg` を落とした場合は初回のみ Finder で右クリック →「開く」、または `xattr -dr com.apple.quarantine /Applications/Alledito.app`。公式ビルドは **Apple Silicon（arm64）のみ**・**macOS 12（Monterey）以降**が対象です（Mermaid の図は Safari 17.4 以上が必要）。Intel Mac は下記「開発（ソースから）」の手順でソースからビルドしてください。
- **Windows / Linux** — [Releases](https://github.com/zyuuryuu/slidecraft/releases) から `.msi` / `.exe`（Windows）・`.AppImage` / `.deb` / `.rpm`（Linux）を取得。

詳しくは [インストールガイド](https://zyuuryuu.github.io/slidecraft/guide/installation.html)。

### 開発（ソースから）

前提: Node.js 20+ ／ Rust 1.70+ ／ Linux は `libgtk-3-dev libwebkit2gtk-4.1-dev librsvg2-dev libssl-dev patchelf`。

```bash
git clone git@github.com:zyuuryuu/slidecraft.git
cd slidecraft && npm install
npm run tauri dev    # Tauri + Vite を同時起動（npm run dev はブラウザ demo）
```

## 開発コマンド

```bash
npm test             # ユニットテスト (Vitest)
npm run typecheck:mcp # MCP レイヤの型チェック（app build は src/mcp を除外）
npm run lint         # ESLint
npm run test:e2e     # E2E (Playwright)
npm run build        # フロントエンドビルド (tsc + vite)
npm run tauri build  # インストーラ生成
npm run docs:dev     # ドキュメントサイト (VitePress) をローカルで
```

貢献方法・コーディング規約は [開発・貢献ガイド](https://zyuuryuu.github.io/slidecraft/guide/contributing.html) を参照。

## プロジェクト構成

```text
src/
  engine/            # 純粋ロジック (DOM/Tauri API 依存なし)
    diagram-painter.ts # 共有 painter (プレビュー SVG ＝ PPTX ネイティブ図形)
    placeholder-filler.ts # Markdown→PPTX テンプレ流し込み
    template-writer.ts # TemplateSpec → テンプレ PPTX 生成
    …
  components/        # React UI ／ ipc/ # Tauri IPC ／ mcp/ # MCP サーバ
src-tauri/           # Rust バックエンド（sidecar・keychain・モデルDL）
tests/ · tests/e2e/  # Vitest ／ Playwright
docs/                # ドキュメントサイト (VitePress)・ADR・設計
public/templates/    # 同梱スライドマスター (.pptx・内蔵 6 種)
samples/             # 入力サンプル（Markdown デッキ・原稿・canonical 30 レイアウトのテンプレ）
```

## 技術スタック

Tauri v2 (Rust) ／ React 19 + TypeScript 5.9 ／ Vite 8 ／ CodeMirror 6 ／ 共有 painter（ネイティブ図形 SVG）＋一部 Mermaid.js ／ PptxGenJS ／ Zod ／ Tailwind CSS 4 ／ Vitest + Playwright ／ 内蔵 AI = llamafile。

## ドキュメント

- 📖 **[ドキュメントサイト](https://zyuuryuu.github.io/slidecraft/)** — 使い方（インストール・スターター・Markdown・図・テンプレート・AI・MCP・FAQ）
- [SKILL.md](SKILL.md) — 上流 AI 向けの利用スキル（MCP 経由でデッキを著作する手順・契約）
- [MCP サーバ仕様](docs/mcp-server.md) — 全ツール・リソース・エラー契約
- [アーキテクチャ決定記録 (ADR)](docs/adr/) ／ [ロードマップ](docs/ROADMAP.md) ／ [実装済みログ](docs/shipped.md) ／ [詳細設計](docs/design/)
- [リリース手順](RELEASING.md) — バージョニング方針とリリース手順

## コード署名

Windows インストーラは、承認後 [SignPath Foundation](https://signpath.org/) の証明書で Authenticode
署名される予定です（現状は未署名）。ビルド・署名・鍵管理の方針は
[コード署名ポリシー](CODE_SIGNING_POLICY.md) を参照。macOS はアドホック署名＋Homebrew、Linux は未署名です。

## ライセンス

**Apache License 2.0** — 全文は [LICENSE](LICENSE)。第三者コンポーネント・同梱バイナリ・
実行時にダウンロードする AI モデル重みの帰属表示は [NOTICE](NOTICE) ／ [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) を参照。

行動規範は [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)、脆弱性報告は [SECURITY.md](SECURITY.md)、貢献は [CONTRIBUTING.md](CONTRIBUTING.md)。
