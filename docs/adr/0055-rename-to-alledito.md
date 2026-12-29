# ADR-0055: 製品名を SlideCraft から Alledito に変える

- Status: Accepted（2026-12-29・オーナーの決定「0.7.0で改名いれて」）
- Date: 2026-12-29

## Context

SlideCraft という名前の製品がほかに多く、区別がつかない。オーナーが新しい名前を Alledito（アレディート。ally + edit）に決め、v0.7.0 に入れると決めた。

0.6.0 と 0.7.0 のテスト版は、SlideCraft の名前で利用者の PC に入っている。Tauri は、アンインストールの登録、既定のフォルダ、ショートカット、MSI の `upgradeCode`、deb / rpm のパッケージ名を製品名から作る。名前だけを変えると、新旧 2 つのアプリが並ぶ。Claude Desktop などの設定にはインストール先の絶対パスが書かれていて、フォルダが変わると動かなくなる。

## Decision

**D1. 見える名前だけを変える。** 新しいコードも、この表に従う。

| 変える（人が読む・打つ） | 変えない（保存・通信・判別に使う） |
| --- | --- |
| 製品名、画面、ウィンドウ、インストーラとその発行者 | 識別子 `com.slidecraft.desktop`（設定・テンプレート・鍵の保存先） |
| コマンド `alledito-mcp`、AI アプリの項目名と MCP サーバの名前 `alledito` | 拡張子 `.scft`、`application/x-slidecraft`、localStorage の `slidecraft_*` |
| `.mcpb` のファイル名と表示名、Homebrew の cask `alledito` | `.mcpb` の `name`（拡張機能の ID）、環境変数 `SLIDECRAFT_*`、`x-slidecraft-*`、`slidecraft://`、`io.slidecraft/*` |
| 書き出し先「書類」の `Alledito` フォルダ | PPTX とテンプレートに書く目印（`<dc:creator>SlideCraft` など。読み込みの判定に使う） |
| 文書、サイト、README | リポジトリ `zyuuryuu/slidecraft`、サイトの URL、tap `homebrew-slidecraft`、過去の ADR と変更履歴 |

**D2. 上書きで置き換える。**

- **Windows `.exe`**：SlideCraft の登録があれば、そのフォルダにインストールし、終わったら古い登録とショートカットを消す（`src-tauri/windows/slidecraft-mcp-path.nsh`）。利用者が別のフォルダを選んだときは、SlideCraft に触らない。`.scft` の関連付けの内部名は変えない（`tauri.windows.conf.json`）。
- **Windows `.msi`**：`upgradeCode` を SlideCraft の値に固定する。フォルダを引き継ぎ、古いショートカットを消す。
- **deb / rpm**：`slide-craft` を置き換えるパッケージとして宣言する。
- **Homebrew**：tap の `cask_renames.json` に載せる（`scripts/mirror-cask.mjs`）。Homebrew は tap の cask を名前ごとに信頼するので、`slidecraft` を入れた人の `brew upgrade` は新しい名前を読まず、自動では移らない。新しい名前を信頼して移すコマンド（`brew trust` と `brew migrate`）をガイドに書く。

**D3. `slidecraft-mcp` も配る。** すべての OS で `alledito-mcp` と同じものが動く。やめる予定は決めない。

**D4. AI アプリの古い項目は、動く間はそのまま認める。** `slidecraft` の項目がこのアプリを起動するなら「設定済み」と扱い、利用者が押したときだけ `alledito` に置き換える。ほかの製品の `slidecraft` には触らない。

**D5. リポジトリの名前は変えない。** GitHub はリポジトリの URL を転送するが、GitHub Pages の URL は転送しない。サイトへのリンクが切れるので、変えるときは別に決める。

## Consequences

- Windows で上書きした PC では、フォルダの名前が `SlideCraft` のまま残る。
- macOS はアプリの場所が変わる。絶対パスで登録した AI アプリは、接続画面で追加し直す。`.dmg` で入れた人は、古い `SlideCraft.app` を自分で消す。
- `.exe` と `.msi` を替える上書きは見つけられない。先に SlideCraft をアンインストールするよう、ガイドに書く。
- 書き出した PPTX のプロパティの「作成者」は SlideCraft のまま。読み込みの判定を先に広げれば変えられる。
- `tests/rename-upgrade.test.ts` が、引き継ぎに要る値と、画面の文言に古い名前が戻らないことを確かめる。

## References

- [ADR-0022](0022-bundle-mcp-cli.md) / [ADR-0038](0038-mcp-stateless-realign.md)（同梱の MCP サーバと 1 語のコマンド）
- [ガイド: SlideCraft から上書きする](../guide/installation.md#from-slidecraft)
