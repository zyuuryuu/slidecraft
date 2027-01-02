# MCP 連携（AI エージェントから駆動する）

Alledito は、Claude Desktop や Claude Code などの **上流 AI エージェント**から
スライドを組み立てられる **headless な stdio MCP サーバ**（`alledito serve`）を備えています。

エージェント（LLM）がスライドの「中身」を考え、Alledito の**決定論エンジン**が
レイアウト選択・収まりの判定・検証・PPTX 生成を担当します。役割を分けることで、
テンプレートのフォントや配色を崩さずに、整ったスライドを AI に任せて作れます。

- **エージェント＝LLM**：サーバ自身は LLM を呼びません。公開するのは決定論的な engine 操作だけです。
- **headless**：webview もブラウザも不要な Node プロセスです（GUI 版とは独立して動きます）。
- **クラウド送信なし**：`alledito serve` 自身は外部に送信しません（後述の egress の節を参照）。

::: tip このページの位置づけ
ここは「なぜ／どう繋ぐか」を掴むための**ユーザー向けの概観**です。
全ツールの引数・戻り値・エラー契約などの**詳細仕様**は
[docs/mcp-server.md（GitHub）](https://github.com/zyuuryuu/slidecraft/blob/main/docs/mcp-server.md)
にまとまっています。
:::

---

## なぜ MCP か

視覚エディタ（[Markdown 記法](/guide/markdown-authoring) で書いて WYSIWYG で確認する使い方）や、
[内蔵オフライン AI](/guide/ai-setup) とは別に、MCP には次のような場面で価値があります。

- **手元のエージェントにスライド作成を任せたい** — 会話の流れで「この内容をスライドにして」と頼み、
  エージェントが Alledito のツールを呼んで組み立て、`.pptx` を書き出せます。
- **GUI を立ち上げずにバッチで回したい** — headless なので、webview を起動せずに
  スクリプト／エージェントから決定論的に生成できます。
- **エンジンの保証をそのまま使いたい** — レイアウトの自動選択・本文があふれたときの警告・テンプレ準拠を
  エンジンが保証するので、エージェントは**内容に集中**できます（harness-over-model）。

この分業のため、サーバが公開するのは「読む」「編集する」「検証する」「出力する」といった
決定論操作だけで、賢さ（何を書くか）はエージェント側に置きます。

---

## セットアップ — 2 通り

MCP サーバは stdio（標準入出力）で通信し、通常はエージェントがプロセスを spawn します。**MCP サーバはアプリに同梱されている**ので、多くの場合ビルド不要です。

### A. パッケージ版から使う（ビルド不要・推奨）

配布インストーラ（brew / .msi / .AppImage）には、**自己完結した MCP サーバ（`cli.cjs`）と Node ランタイムが同梱**されています（**v0.2.0 で同梱**）。システムに Node が無くても、ソースを clone しなくても動きます。

**macOS（Homebrew）** — cask が `alledito-mcp` を PATH に置くので、そのまま登録できます：

```bash
brew install --cask zyuuryuu/slidecraft/alledito   # 済みなら不要
claude mcp add alledito -- alledito-mcp           # Claude Code の場合
```

**Windows（`.exe` / `.msi`）・Linux（`.deb` / `.rpm`）** — **v0.6.0 以降**のインストーラも `alledito-mcp` を PATH に置くので（ユーザ単位・アンインストールで除去）、同じ 1 行で登録できます。Windows はインストール後に**新しく開いた**ターミナルから有効です。AppImage は `--appimage-extract` で展開した `squashfs-root/usr/bin/alledito-mcp` の絶対パスを登録します。

::: info 以前の名前（slidecraft-mcp）
アプリの名前が SlideCraft だった v0.6.0 まで、このコマンドは `slidecraft-mcp` でした。その名前の登録も動きます。✨ AI の接続画面から、Alledito の項目に置き換えることもできます。
:::

Claude Desktop / Cursor など mcp.json で登録する場合は `{"command": "alledito-mcp"}` を書きます。ランチャを使わず、同梱 node ＋ cli.cjs を直接指す方法や OS 別の詳細は [MCP サーバ仕様](https://github.com/zyuuryuu/slidecraft/blob/main/docs/mcp-server.md) の「使い方は 2 通り」を参照してください。

### B. ソースから起動（開発版）

ソースを clone してビルドします。エージェント連携の改造や engine のデバッグ向けです。

```bash
npm install
npm run build:mcp        # → dist/mcp/cli.js を生成（esbuild, Node ESM。node_modules 外部化＝リポジトリ内で実行）
node dist/mcp/cli.js     # stdio で MCP サーバとして待機（通常はエージェントが起動する）
```

::: tip 書き出したファイルの場所
AI が書き出した `.pptx`・PDF・PNG と、保存した `.scft` は、「書類」（ドキュメント）の `Alledito` フォルダに入ります。
書き込むのはこのフォルダだけで、同じ名前のファイルがあれば上書きせずに番号を付けます。
`--root <dir>` を付けると、読み書きする場所をそのフォルダに変えられます。`--no-fs` を付けると、ファイルを一切書きません
（[MCP サーバ仕様](https://github.com/zyuuryuu/slidecraft/blob/main/docs/mcp-server.md)）。
:::

::: details ソースから動かす前提
`alledito serve` は純粋 TS エンジン（`src/engine/*`）だけを import し、DOM/Tauri に依存しません。
ソースからのビルドには Node.js 20+ が必要です（[インストール](/guide/installation) の「ソースから動かす」を参照）。
:::

---

## エージェントからの接続

**いちばん簡単なのは GUI から設定する方法です。** ✨ AI を開くと、この PC に入っている AI アプリ（Claude Code／Claude Desktop／GitHub Copilot／VS Code + Copilot／Cursor〔Grok Build〕）を見つけて選んだ状態で出ます。「実行内容」と「書き込み先」を確認して「〜の設定に追加」を押すと、その AI アプリの設定に Alledito が追加されます。

| 接続先 | 「設定に追加」の実行内容 | 書き込み先 |
| --- | --- | --- |
| Claude Code | `claude mcp add --scope user …` を実行 | `~/.claude.json` |
| Claude Desktop | 設定ファイルに `alledito` の 1 項目を書く（書いた後、Claude Desktop を起動し直します） | `claude_desktop_config.json` |
| GitHub Copilot | `copilot mcp add …` を実行 | `~/.copilot/mcp-config.json` |
| VS Code + Copilot | 設定ファイルに `alledito` の 1 項目を書く | `~/.copilot/mcp-config.json`（VS Code の Copilot と Copilot CLI が同じファイルを読みます） |
| Cursor（Grok Build） | 設定ファイルに `alledito` の 1 項目を書く | `~/.cursor/mcp.json` |

::: tip Claude Desktop と Claude Code のどちらを選ぶか
Claude のデスクトップアプリを使っているなら、**Claude Desktop** を選びます。アプリのチャットでも Code でも使えるようになります。ターミナルの `claude` で使うときは **Claude Code** を選びます。

| 登録する先 | アプリのチャット | アプリの Code（この PC で動かすとき） | ターミナルの Claude Code |
| --- | --- | --- | --- |
| Claude Desktop | ○ | ○ | × |
| Claude Code | × | ○ | ○ |

アプリの Code が両方の設定を読むことは、[Claude Code の公式文書](https://code.claude.com/docs/en/desktop#mcp-servers-from-the-claude-desktop-chat-app)にあります。デスクトップアプリの Claude Code だけが入っていて `claude` コマンドが無い PC では、Claude Desktop を選んだ状態で出ます。Claude Code に切り替えたときは、アプリに入っている Claude Code を使って登録します（v0.6.0 では Claude Code が出ません）。
:::

設定ファイルを書くときは、ほかの設定を変えず、元のファイルの控え（`<ファイル名>.alledito-backup-<時刻>`）を同じフォルダに残します。アプリが見つからないときや設定ファイルを読めないときは、書き込まずに理由を出し、手で貼る内容をコピーします（Cursor は追加リンクを開きます）。

設定に追加しただけでは、まだつながりません。手順は 3 つで、接続の画面の上に現在の手順が表示されます。

1. **設定に追加** — Alledito で「〜の設定に追加」を押します。
2. **AI アプリで依頼** — Claude Desktop はいったん終了して開き直します（ウィンドウを閉じるだけでは終了しません）。Claude Code は新しいセッションで話しかけます。Claude には、依頼文を入力した状態で開くボタンもあります（送信はご自身で行います）。ターミナルの Claude Code をこのボタンで開けるのは、前に一度使ったことがある PC です。
3. **許可** — 初めの 1 回だけ、Alledito に確認が出るので［許可］を押します。AI の返事が止まっていたら、AI アプリに戻って、もう一度同じことを頼みます。

つながると、接続の画面は自動で閉じます。つながらないときは、設定に追加した後に表示される「接続できない場合」から「接続を確認」を使えます。手で貼る文字列（コマンド・JSON）、HTTP 直結、接続を許可したクライアントの一覧は、その中の「詳細」にあります。つないだ後の ✨ AI は画面の右の列で、接続の状態の右の「…」から「許可したアプリ」（取り消しもここ）・「接続の設定」・「停止」を選べます。

以下は手で登録するときの例です（**パッケージ版（A・推奨）**）。macOS で brew 導入済みなら `alledito-mcp` がそのまま使えます。

### Claude Code

```bash
claude mcp add alledito -- alledito-mcp
```

::: details `claude` コマンドが見つからないとき（デスクトップアプリの Claude Code だけを使っている場合）
Claude のデスクトップアプリに入っている Claude Code だけを使っている PC では、ターミナルで `claude` が使えないことがあります。アプリで使うだけなら、✨ AI の画面から **Claude Desktop** に登録すれば、チャットでも Code でも使えます。Claude Code に手で登録するときは、次のどちらかにします。

- **設定ファイルに書く** — Claude を終了し、ユーザーフォルダの `.claude.json`（Windows は `%USERPROFILE%\.claude.json`、macOS と Linux は `~/.claude.json`）の控えを取ってから、一番外側の `mcpServers` に `alledito` を足します。ファイルにはほかの設定も入っているので、消さずに 1 項目だけ足してください。`mcpServers` が無ければ、次の形で一番外側に作ります。

```json
{
  "mcpServers": {
    "alledito": {
      "type": "stdio",
      "command": "alledito-mcp"
    }
  }
}
```

- **`claude` コマンドを入れる** — [Claude Code の公式の手順](https://code.claude.com/docs/en/quickstart)で CLI を入れ、新しく開いたターミナルで上の 1 行を実行します。

コマンドで登録するとき、設定ファイルと同じくすべてのフォルダで使えるようにするには `claude mcp add --scope user alledito -- alledito-mcp` とします。登録した後は、新しいセッションから使えます。
:::

### Claude Desktop / Cursor（Grok Build）

**Claude Desktop** は、リリースの Assets にある `.mcpb`（macOS: `alledito-darwin-arm64.mcpb`、Windows: `alledito-win32-x64.mcpb`）を、Claude Desktop の **設定 → 拡張機能** から入れると導入できます（設定画面へのドラッグでも可・JSON 編集不要・Node 同梱）。GUI の「接続できない場合」からもダウンロードできます。`.mcpb` が無い版や Cursor では、次の JSON を登録します。

[内蔵テンプレート 6 種](/guide/templates#内蔵テンプレート)は GUI につながなくても使えます（`list_templates` → `use_template`）。GUI に取り込んだテンプレを Claude Desktop から使うには、Alledito の GUI を起動します。**起動の順番は問いません。** Claude Desktop を先に起動していても、GUI を後から起動すれば、次のツール呼び出しで自動的につながります（Claude Desktop の再起動は要りません）。つながった後に取り込んだテンプレートも、そのまま AI の一覧に出ます。削除したものは一覧から消えます。協働のホストは GUI と一緒に自動で起動するので、押すボタンはありません（止めたいときは ✨ AI の「…」の「停止」、戻すときは「再開」）。AI がデッキを操作している間は、ツールバーの下の帯に協働の帯が出ます。帯は 1 本だけなので、新しいバージョンのお知らせなど他の帯はその間は隠れ、協働が終わると表示されます。

- **初めてつなぐときだけ、GUI で許可します。** GUI に「〈Claude Desktop〉が Alledito への接続を求めています」というダイアログが出るので、心当たりがあれば［許可］を押します。閉じたり［拒否］を押したりすると拒否になります（既定は拒否）。許可を待つあいだ、AI には `authorization-pending`（GUI で許可してから呼び直す）が返ります。許可は覚えておくので、Claude Desktop や GUI を起動し直してもダイアログは出ません（Claude Desktop がサーバを 2 本起動しても、ダイアログは 1 回です）。許可したアプリは ✨ AI の「…」→「許可したアプリ」に並び、［取り消し］で取り消せます。取り消した後の呼び出しには `authorization-revoked` が返り、サーバが自動で申し込み直すので、もう一度ダイアログが出ます。［拒否］した場合、その AI アプリは GUI を起動し直すまで単独のまま動きます。［許可］を押す前に AI アプリが終了していたときは、次につないだときにもう一度ダイアログが出ます。
- **別々の資料を同時に進められます。** 同じ AI アプリを 2 つ以上開いて、それぞれ別の資料を作らせても、互いに切れません（ダイアログは増えません）。AI が作った資料は、それぞれ別のタブに出ます。AI がどの資料かを言わずに直そうとすると Alledito は断るので、見ている資料が勝手に書き換わることはありません。AI に見えるのは、その AI が作った資料と、あなたが渡した資料だけです（[開いている資料を AI に渡す](#開いている資料を-ai-に渡す)）。
- **単独で deck を開いているときは、自動では乗り換えません。** GUI が見つかると、結果の `note` に「今の deck を保存してから `close_document` で閉じてください」と出ます（単独の deck を黙って捨てないため）。閉じた後の呼び出しから GUI につながります。GUI を終了すると、次の呼び出しで単独（deck なし）に戻り、`note` で知らせます。
- **許可済みのクライアントが急に拒否される（`authorization-denied`・理由 `proof-failed`）とき**: そのクライアントが許可の証明に使う秘密を失った（または、別のプログラムが同じ名前を名乗った）ときに起きます。心当たりのある正規のクライアントなら、「接続の設定」→「接続できない場合」→「詳細」の「接続を許可したクライアント」で該当するクライアントを［取り消し］てから、AI アプリ（または GUI）を起動し直してつなぎ直してください。もう一度ダイアログが出て、［許可］すると新しい秘密が保存されます（AI アプリ側の資格情報ファイルを手で消す必要はありません。拒否された後のアダプタは、その GUI の起動中は申し込み直さないため、起動し直しが要ります）。

`claude_desktop_config.json`（Cursor〔2026-12 から Grok Build〕は `~/.cursor/mcp.json` またはプロジェクト直下 `.cursor/mcp.json`）の `mcpServers` に登録します。

```json
{
  "mcpServers": {
    "alledito": {
      "command": "alledito-mcp"
    }
  }
}
```

> **接続できない場合**：`alledito-mcp --doctor` を実行すると、サーバを実際に起動して応答・版・tools の本数・`--root` を 1 画面で確認できます（GUI の「接続できない場合」の「接続を確認」も同じ診断です）。詳細は [MCP サーバ仕様](https://github.com/zyuuryuu/slidecraft/blob/main/docs/mcp-server.md) を参照。

### 開いている資料を AI に渡す

アプリの接続を許可しても、開いている資料は AI に見えません。資料は 1 つずつ渡します。

- **自分から渡す** — ✨ AI の「この資料と AI」で「AI に共有」を押すと、共有コード（その資料を 1 回だけ渡せる使い捨ての文字列）の入った文ができます。それを使わせたい会話に送ります。使えるのは 10 分以内に 1 回です。もう 1 つの会話にも渡すときは「別の会話にも共有」で新しい文を作ります。
- **AI から頼まれて渡す** — AI が資料を使いたいと言うと、Alledito に確認が出ます。渡す資料を選んで［許可］を押します。閉じたときは渡しません。
- **初めてつなぐときに渡す** — 接続を許可するダイアログの「開いている『…』の使用も許可する」に印を付けると、接続と同時に渡せます。

共有している間、その資料では次の操作ができません：スライドの追加・複製・削除・並べ替え、画像の貼り付け・移動、テンプレートの変更、AI の一括編集、提案をまとめて採用する操作、資料を閉じる操作。文字・表・図の編集と、元に戻す操作はできます。やめるときは次のどちらかです。

- 資料の上の帯の「この資料の共有を終了」を押すと、その資料をどの AI も使えなくなります。AI が変えた内容は残り、ほかの資料の共有は続きます。その資料の依頼メモと「AI の変更」の一覧は消えます。
- ✨ AI の「…」→「許可したアプリ」では、アプリごと、または資料ごとに取り消せます。

同じ資料を 2 つの会話に渡すこともできます。ほかの会話やあなたが変えたスライドを、AI が知らないまま上書きすることはありません。「AI の変更」には、どの AI が変えたかが出ます。同じアプリの会話は `#1`、`#2` の番号で見分けます。

許可は、最後に使ってから 24 時間たつか、Alledito を終了すると切れます。続けるときは、もう一度共有してください。

::: warning 機密の資料を渡す会話では、Web などの道具を切ってください
AI アプリは、渡した資料の中身を Web 検索などの別の道具で外へ送れます。Alledito からは止められないので、AI アプリの側で切ります。また、資料の許可はアプリに対して出ます。同じアプリの別の会話に共有コードの文や資料の番号（`docId`）を貼ると、その会話からも資料を使えることがあります。
:::

### GitHub Copilot（VS Code・CLI）

VS Code の Copilot と GitHub Copilot CLI は、同じユーザ設定 `~/.copilot/mcp-config.json`（`COPILOT_HOME` を設定していればその下）を読みます。Copilot CLI があれば、次の 1 行で登録できます。

```bash
copilot mcp add alledito -- alledito-mcp
```

ファイルに直接書く場合は `mcpServers` の下に足します（各サーバに `"type": "stdio"`）:

```json
{
  "mcpServers": {
    "alledito": {
      "type": "stdio",
      "command": "alledito-mcp",
      "tools": ["*"]
    }
  }
}
```

VS Code の `.vscode/mcp.json` やプロファイルの `mcp.json`（キーが `servers` の形式）は、VS Code が 2027-02 に廃止予定とする Local ハーネス用です。新しく登録するときは上の `~/.copilot/mcp-config.json` を使います（[VS Code の MCP 設定](https://code.visualstudio.com/docs/agents/reference/mcp-configuration)・[Copilot CLI の MCP](https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers)）。

::: details Windows で `.cmd` を直接起動できないクライアント、v0.5.0 以前、AppImage、ソース版（B）で登録する
- **Windows**: v0.6.0 以降は `alledito-mcp`（実体は `alledito-mcp.cmd`）が PATH にあります。クライアントが `.cmd` を直接 spawn できない場合は `command` を `cmd`、`args` を `["/c", "alledito-mcp"]` に（Claude Code: `claude mcp add alledito -- cmd /c alledito-mcp`）。
- **v0.5.0 以前のインストーラ**（ランチャ無し）: **同梱 node ＋ `cli.cjs` の絶対パス**で登録します。Windows は `command` = `<インストール先>\node.exe`、`args` = `["<インストール先>\cli.cjs"]`（同じフォルダ）、Linux は `command` = `/usr/bin/node`、`args` = `["/usr/lib/Alledito/cli.cjs"]`。
- **AppImage**: `./Alledito_<ver>_amd64.AppImage --appimage-extract` で展開し、`squashfs-root/usr/bin/alledito-mcp` の絶対パスを `command` に。
- **ソース版（B）**: `command` を `node`、`args` を `["/absolute/path/to/slidecraft/dist/mcp/cli.js"]`（絶対パス）に。Claude Code では `claude mcp add alledito -- node /absolute/path/to/slidecraft/dist/mcp/cli.js`。

Copilot は上記いずれの場合も `"type": "stdio"` を併記します（Copilot CLI では `copilot mcp add alledito -- <command> <args>`）。OS 別の仕組みと注意点は [MCP サーバ仕様](https://github.com/zyuuryuu/slidecraft/blob/main/docs/mcp-server.md) を参照してください。
:::

登録後、エージェントから Alledito のツール群（後述）が見えるようになります。

::: warning HTTP エンドポイントを直接登録しないでください（アンチパターン）
どのクライアントでも、登録するのは上記の **stdio コマンド（`alledito-mcp`）1本**です。GUI 協働ホストの
**HTTP エンドポイント（`http://127.0.0.1:ポート/mcp`＋Bearer トークン）を直接**エージェントに登録しないでください。
協働ホストの**ポートはエフェメラル・トークンは起動ごとにローテーション**する設計（セキュリティ上わざと固定しません）なので、
直接登録すると **GUI を再起動するたびに設定を書き換える**羽目になります。

`alledito-mcp` を登録しておけば、CLI がツール呼び出しのたびにホストを discover し、GUI 稼働中はその HTTP ホストへ
**中継（forward）**します（ポート/トークンは CLI が内部で取得＝**あなたは触りません**）。GUI が無ければ solo で動きます。
＝**1つの静的設定のまま、協働も単独も自動で切り替わり、port/token を追いかける作業が消えます**（アダプティブ・フロント・ADR-0033）。

もし既に HTTP 直登録している場合は、その登録を削除して stdio コマンドに置き換えてください
（Claude Code: `claude mcp remove alledito` → `claude mcp add alledito -- alledito-mcp`）。
:::

---

## スキル（SKILL.md）のセットアップ

MCP 接続で渡るのは**ツール**（エンジンの操作）です。加えて、エージェントに**「どう著作するか」の手順**を渡すと、
狙いどおりのデッキが安定して作れます。そのための手順書が
[`SKILL.md`](https://github.com/zyuuryuu/slidecraft/blob/main/SKILL.md) です — 接続 → `bootstrap`（著作契約を
1 回で取得）→ テンプレ調達 → `set_slide_markdown` → 図 → `get_deck_issues` フィードバックループ（画像確認は
最後に 1 回）→ `validate_deck`/`export_pptx` の**手順だけ**を 40 行以内にまとめています。never-silent・envelope・
`data:image` のみ、等の契約そのものはサーバが語ります（`bootstrap` の応答とツール説明に含まれる・ADR-0037 D3）。

**渡し方（エージェント別）:**

- **Claude Code / Agent Skills** — `SKILL.md` を**スキルとして配置**します（frontmatter に `name` / `description` 付き）。
  リポジトリ内で作業させる場合はそのまま読まれます。
- **Claude Desktop など** — 会話の冒頭で `SKILL.md` の内容を**システム指示／コンテキストとして渡す**（貼り付け・添付）。

::: tip 実行時の契約が最優先
`SKILL.md` は**汎用の手順**です。いま読み込んでいるテンプレの**正確な書式・レイアウト名・本文 budget** は、
実行時に `bootstrap()`（＝`get_authoring_guide()` 等を 1 回にまとめたもの）が返す**自己記述コントラクト**が
常に最新・正典です。エージェントには「まず `bootstrap` を呼ぶ」と伝えてください（`SKILL.md` にもそう明記しています）。
:::

---

## 主要ツールの概観

サーバは多数のツールを公開しますが、覚えるべき流れはシンプルです。まず **`get_authoring_guide`**
で「このテンプレでの書き方」を受け取り、それに沿って著作するのが基本です。

### 入口（プロジェクトを開く／作る）

| ツール | 役割 |
|---|---|
| `open_project(dataBase64)` | base64 の `.scft` を読み込む。`{slideCount, diagnostics, contract}` を返す |
| `new_project(templateBase64, markdown?)` | base64 の `.pptx` テンプレ（＋任意の Markdown）から新規作成。GUI の原稿入力（📝 原稿入力）と同じ整形パスを通る |
| `create_template(spec?)` | テンプレの bytes が無いとき、名前＋フォント＋9 色パレットから**テンプレを生成**し、`use_template` に渡す `templateId` を返す。欠落は preset で補完 |

### 契約を読む（書き方を知る）

| ツール | 役割 |
|---|---|
| `get_authoring_guide()` | **著作の入口**。このテンプレのレイアウト名に解決した Markdown 書式、区切りコメント（`<!-- col/kpi/step -->`）、表/コード、本文 budget、図ガイドへのポインタ |
| `get_diagram_types()` | 図の種類メニュー（authorable な **13 種**） |
| `get_diagram_guide(type)` | 選んだ図タイプの構文＋JSON 例 |
| `get_slide_pattern(id?)` | 経営報告でよく使うページの型（KPI・増減要因・要因の分解・予実・案の比較・ロードマップ・承認の依頼など 16 種）。省略で一覧、`id` を渡すと中身を入れ替えて使う 1 枚分の Markdown |

図の書き分けは視覚エディタと同じです。ネイティブ **13 種**は ` ```diagram `（DiagramSpec）に、
`class` / `state` / `ER` / `mindmap` は ` ```mermaid ` に書きます。詳しくは [図](/guide/diagrams) を参照してください。

### スライドの内容を読む／編集する

| ツール | 役割 |
|---|---|
| `get_slide(index)` | 1 スライドの**構造化 read**（解決レイアウト・図の有無・箇条書き数・budget・capacity（本文容量の実測）・predictedSplit（分割ドライラン）・当該 issues・Markdown）。1 呼び出しで編集計画が立つ |
| `get_slide_markdown(index)` | 1 スライドの素の Markdown（レイアウト解決済み） |
| `get_slide_image(index)` | 1 スライドの**現在の描画を PNG で返す**（AI の視覚デザインチェック）。preview / HTML 書き出しと同じ共有描画をローカルの Chrome/Edge で撮る（960×540px）。任意機能（後述） |
| `get_slide_html(index)` | 1 スライドの**現在の描画を自己完結 HTML 文字列で返す**（`get_slide_image` と同じ共有描画・script ゼロ・フォント埋め込み済）。ローカルに Chrome/Edge が無い環境でも、呼び出し側の任意の手段でラスタ化できる |
| `get_deck_image(start?, columns?, maxSlides?, onlyChanged?)` | deck **全枚のサムネイルを 1 枚の PNG**（格子・各セル左上に 0-based index）で返す。仕上がり確認は最後にこれを 1 回（1 枚ずつ `get_slide_image` を呼ぶ往復を無くす）。既定 5 列・最大 30 枚（少ない列数を指定すると、読める大きさを保つために枚数が減ることがあります）、載らなかった分は `truncated:true`＋`nextStart` で続きを取る。`onlyChanged:true` は、前に見たときから描画が変わったスライドだけを返す |
| `get_deck_html(start?, columns?, maxSlides?)` | `get_deck_image` と同じコンタクトシートを**自己完結 HTML 文字列**で返す（ブラウザ無し環境向け） |
| `set_slide_markdown(index, markdown)` | 1 スライドを差し替え（図/mermaid は自動保持・検証・不正は never-silent 拒否） |
| `set_slide_diagram(index, source, format, ...)` | 図を DiagramSpec/Mermaid で設定。図ありは置換、テキストスライドには本文領域へ追加。図が 2 つ以上のスライドは `figure` で何番目かを指定 |
| `apply_design_intent(index, intent)` | 図に**空間意図**を反映（テキスト左/図右・ノード強調・向きの変更）※図を持つスライドのみ |

スクリーンショットの中の部品を赤丸・赤枠で示すときは、`get_image_grid`（画像に 10% の目盛りを重ねた画像）でだいたいの位置を読み、`snap_mark` に渡すと、部品の外形に合った `<!-- mark: … -->` の行が返ります（[書き方](/guide/markdown-authoring#画像・表・図の一部を赤丸・赤枠で示す-mark)）。

::: warning デッキ全体の置換に注意
`set_deck_markdown(markdown)` は deck 全体を置換し、**図は保持されません**。
1 枚だけ直したいときは `set_slide_markdown` や `insert_slide` を使ってください。
:::

::: tip 視覚チェック（`get_slide_image`）にはブラウザが要る
`get_slide_image` はマシンに既にある **Chrome/Edge だけ**で撮ります（**同梱も自動ダウンロードもしません** —
陳腐化した＝穴の開いたブラウザを配らないため）。未検出でも黙って失敗せず `{ok:false, code:"browser-not-found"}` で
案内します（`SLIDECRAFT_BROWSER` でパス指定可）。撮影はネット遮断・使い捨てプロファイルで行い、埋め込みフォントの
おかげで CJK でも文字化けしません。**任意機能**なので、ブラウザが無くても著作・出力は成立します。
:::

### 構造操作（スライドの並び）

| ツール | 役割 |
|---|---|
| `insert_slide(index, markdown, position?)` | 前/後に 1 枚挿入（他スライドの図は保持＝surgical） |
| `delete_slide(index)` | 削除（最後の 1 枚は never-silent 拒否） |
| `move_slide(fromIndex, toIndex)` | 並べ替え（図/レイアウト保持） |
| `duplicate_slide(index, position?)` | 複製（図/表/コードを byte-identical に） |

### 決定論レバー（あふれ・整形の自動処理）

| ツール | 役割 |
|---|---|
| `split_overflowing_slides()` | 溢れた本文スライドを全部、**フォント縮小なしで**機械的に分割する。自動では実行されない |
| `convert_bullets_to_table(index)` | key-value の箇条書き → GFM 表（対象なしは「該当なし」で成功） |

### テンプレートの調整と診断の設定

| ツール | 役割 |
|---|---|
| `augment_template(structures?)` | テンプレに無いレイアウト（2 列・3 列・比較・カード・KPI）を足した派生テンプレに差し替える（元のテンプレは変わらない） |
| `adjust_template(recipe)` | 書体・文字サイズ・色を変えた派生テンプレに差し替える |
| `set_review_rules(rules)` | 「表にできます」「タイトルが無い」などのレビュー規則を、規則ごとに on/off する（そのセッションの間だけ） |

### 人との協働（GUI につながっているときだけ）

| ツール | 役割 |
|---|---|
| `request_document(shareCode?, reason?)` | 人が開いている資料を使う許可をもらい、以後の呼び出しに付ける `docId` を得る。共有コードがあればすぐに、無ければ人が画面で資料を選ぶ |
| `get_user_focus(docId)` | その資料で、人が GUI で選んでいるスライド。「このスライドを直して」が通じる |
| `list_request_memos()` | 人がスライドに付けた依頼メモを読む |
| `resolve_request_memo(memoId, resolution?)` | 片付けたメモを、何をしたかの一言を添えて完了にする |

AI の変更の一覧と取り消しは人が行う操作なので、GUI にだけあります（[AI アプリと一緒に作る](/guide/ai-setup#ai-アプリと一緒に作る)）。

### 定型の依頼（MCP プロンプト）

MCP プロンプトに対応した AI アプリでは、メニューやスラッシュコマンドから選べます。

| プロンプト | 内容 |
|---|---|
| `make_deck` | 依頼や原稿からデッキを作る（章立てを先に確認する） |
| `fix_selected_slides` | GUI で選んでいるスライドを、指示どおりに直す |
| `review_deck` | デッキ全体を見直し、直せるものを直して報告する |

### 検証・保存・出力

| ツール | 役割 |
|---|---|
| `validate_deck()` | deck 検証＋`exportReadiness`（変換不能な Mermaid をスキャン） |
| `save_project()` | `.scft` を保存する。「書類」の Alledito フォルダに入れて `{path, file}` を返す（`includeBase64: true` ならファイルにせず中身 `{dataBase64}` を返す）。下の 3 つも同じ |
| `export_pptx(onUnsupportedMermaid?, charts?)` | `.pptx` を native-vector で headless 生成して `{dataBase64, skipped}` を返す。`charts: "native"` で円・棒・折れ線・レーダーを PowerPoint のグラフ（データの編集ができる形式）にする |
| `export_pdf(onUnsupportedMermaid?)` | デッキを PDF にして `{dataBase64, pages, skipped}` を返す（1 スライド 1 ページ・文字は選択可・ローカルの Chrome/Edge が必要） |
| `export_png(onUnsupportedMermaid?)` | 全スライドを 1 枚ずつ PNG（1920×1080）にし、連番の ZIP 1 つにして `{dataBase64, slides, width, height, skipped}` を返す（ローカルの Chrome/Edge が必要。枚数が多いときは `--root` を付けてファイルに書き出す） |

::: tip 変換不能な Mermaid の扱い
13 種のネイティブ図と表は編集可能な PPTX シェイプとして出ます。変換可能な Mermaid も自動でネイティブ図になります。
一方 **`gitGraph` / `sankey` / `C4` などは headless で描けない**ため、`export_pptx` は既定で reject します
（無言で消しません）。`onUnsupportedMermaid: "skip"` を渡すと当該スライドを省略し `skipped` で報告します。
事前チェックは `validate_deck` の `exportReadiness` で可能です。
:::

---

## 典型的なループ（エージェント視点）

エージェントが辿る流れは概ね次のとおりです。

0. **テンプレを調達** — 既存 `.scft` を `open_project`、または `.pptx` を `new_project` に渡す。
   bytes が無ければ `create_template(...)` で生成し、返った `templateId` を `use_template` の `id` に渡します。
1. **契約を読む** — 開いた戻りの `contract` と `get_authoring_guide` で書式を把握。図を入れるなら
   `get_diagram_types` → `get_diagram_guide(type)` で構文を得る。
2. **著作／編集** — `set_slide_markdown(i, md)` で 1 枚ずつ（budget 内に収める）。構造は
   `insert_/delete_/move_/duplicate_slide`、図は `set_slide_diagram`。状態は `get_slide(i)` で構造化して確認。
3. **次の一手に従う** — 編集の戻りに付く `hints`（決定論・同じ deck なら同じ hints）に従う。
   key-value→`convert_bullets_to_table(i)`。編集の戻りの `diagnostics` には、必ず直す課題のうちまだ伝えていないものだけが載る。
   あふれは、短くする・配置を変える・分ける、から内容で選ぶ（スライドは自動では分かれない）。同じ課題は 2 度届かないので、わざと残してもよい。
   直し終えたら `get_deck_issues` を 1 回呼び、全体を確かめる。
4. **検証** — `validate_deck` で `exportReadiness` を確認。
5. **出力** — `export_pptx`（または `save_project`）でファイルにします。「書類」の Alledito フォルダに入ります。

::: details エラーの返り方（概略）
拒否はすべて `{ ok: false }` の JSON で返り、想定外の例外だけが `isError: true` になります。
ドメイン拒否（不正 Markdown・最後の 1 枚削除など）は `error` のみ、ガード拒否（範囲外 index・未オープンなど）は
機械可読な `code` が付きます。完全な契約は
[docs/mcp-server.md](https://github.com/zyuuryuu/slidecraft/blob/main/docs/mcp-server.md) を参照してください。
:::

---

## 協働ホストモード（GUI 起動 → AI が同じ deck へ相乗り）

登録するコマンドは1つ（`alledito serve` / `alledito mcp`）で、**GUI が起動中かどうかをツール呼び出しのたびに自動判定**します
（アダプティブ・フロント・ADR-0033）。GUI が協働ホストを稼働していれば AI はそこへ**相乗り**し、人が渡した deck を
一緒に編集できます（居なければ単独で動く）。**MCP 設定を2つ書き分ける必要はありません**。

- **複数ドキュメントの lifecycle** — `list_documents` / `request_document` / `close_document`。GUI 協働では
  複数の資料を扱えます。AI は `docId` を毎回渡し、`close_document` は使う許可を返すだけです（資料は人の手元に残ります）。単独モードには `close_document` だけがあり、deck を閉じると GUI へ乗り換えられます（ADR-0040 D2）。
- **サーバ側 `undo` / `redo`** — deck の真実を1手戻す／やり直す。**単独モードでも効きます**（管制を1つに統一した
  ADR-0033 D1 の成果）。
- **登録済みテンプレの活用** — GUI が `register_templates` で master レジストリを host に投入すると、
  AI は `list_templates` で一覧を見て `use_template(id, markdown?)` で**新規プロジェクトを mint** できます。
  bytes を運ばずにテンプレを選べるため、host 経由ではこれが最短です（単独モードはテンプレ bytes か `create_template`、または組み込みの Midnight と GUI の内蔵テンプレート 6 種を同じ `list_templates` → `use_template` で選べます）。

人が渡した deck に AI が相乗りして編集し、人が結果を確認する協働が成立します。編集が競合した場合は
楽観ロックで検出され、クライアントが再取得します。

---

## データの送信（egress）について

- `alledito serve` 自身はクラウドにも LLM にも送信しません。
- ただし**エージェントに接続した時点で、deck の内容はそのエージェントのモデルに渡ります**。
  「接続する」という選択そのものが opt-in の egress です。機密スライドを扱う場合は、
  ローカル/クラウドのどちらのエージェントに繋ぐかで判断してください。
- GUI 側の AI Assist には別途「ローカルモデル限定モード」があり、そちらは GUI → LLM の送信を統治します
  （MCP 経路とは別の境界）。詳しくは [AI設定](/guide/ai-setup) を参照してください。

---

## 関連ページ

- [図（ダイアグラム）](/guide/diagrams) — `diagram` フェンスの 13 種と `mermaid` の書き方
- [Markdown 記法](/guide/markdown-authoring) — エージェントが書く Markdown の文法
- [テンプレート](/guide/templates) — `.pptx` の取り込みと新規作成
- [AI設定](/guide/ai-setup) — 内蔵オフライン AI とローカルモデル限定モード
- [FAQ](/guide/faq) — よくある質問
- [docs/mcp-server.md（GitHub）](https://github.com/zyuuryuu/slidecraft/blob/main/docs/mcp-server.md) — 全ツール・リソース・エラー契約の詳細仕様
