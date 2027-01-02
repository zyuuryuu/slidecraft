# Alledito MCP サーバ（`alledito serve`）

上流の AI エージェント（Claude Desktop / Claude Code など）から Alledito を駆動するための
**headless な stdio MCP サーバ**。エージェントがスライドの「中身」を考え、Alledito の
**決定論エンジン**がレイアウト・収まりの判定・検証・PPTX 生成を担う（harness-over-model）。

- **エージェント＝LLM**：サーバ自身は LLM を呼ばない。公開するのは決定論的な engine 操作だけ。
- **headless**：webview もブラウザも不要（Node プロセス）。WSL2 の GUI 問題とは無関係。
- **既定**：資料のファイルは読まない。書くのは、AI が書き出し・保存をしたときの**新しいファイルだけ**で、場所は「書類」の `Alledito` フォルダ 1 か所
  （下記「ファイルの受け取り方」・ADR-0051）。信頼境界は「起動した親エージェント」＝OSユーザ。
- **`--no-fs`**：資料のファイルを一切読み書きしない。中身は頼まれたときだけ base64 で返す。
- **`--root <dir>`（opt-in・ADR-0035）**：指定すると `export_pptx`/`save_project`（出力）と
  `open_project`/`new_project`（入力）は base64 の代わりに **`<dir>` 配下のファイルで受け渡し**できる
  （大きいデッキで base64 の +33% と AI コンテキスト圧迫を避ける）。
  詳細は下記「scoped fs 入出力」。

- **以前の名前**：v0.6.0 までは SlideCraft（コマンドは `slidecraft-mcp`）。その名前の登録も動く（[ADR-0055](adr/0055-rename-to-alledito.md)）。

---

## 使い方は 2 通り

MCP サーバはアプリに**同梱**されているので、通常はビルド不要です。開発者はソースから起動もできます。

### A. パッケージ版から使う（ビルド不要・推奨）

配布インストーラ（brew / .msi / .AppImage）には、**自己完結した MCP サーバ（`cli.cjs`）と Node ランタイムが同梱**されています。システムに Node が無くても、ソースを clone しなくても動きます（v0.1.1 以降）。

**macOS（Homebrew）** — cask が `alledito-mcp` を PATH に置くので、そのまま登録できます：

```bash
brew install --cask zyuuryuu/slidecraft/alledito   # 済みなら不要
claude mcp add alledito -- alledito-mcp
```

**macOS** はランチャを使わず**直接**登録することもできます（同梱 node ＋ 同梱 cli.cjs を指す。パスは検証済み）：

```json
{
  "mcpServers": {
    "alledito": {
      "command": "/Applications/Alledito.app/Contents/MacOS/node",
      "args": ["/Applications/Alledito.app/Contents/Resources/cli.cjs"]
    }
  }
}
```

**Windows（`.exe` / `.msi`）・Linux（`.deb` / `.rpm`）** — **v0.6.0 以降**のインストーラは macOS と同じく **`alledito-mcp` を PATH に置きます**（ユーザ単位・アンインストールで除去・インストーラのログに表示）。登録は同じ 1 行です（#519）：

```bash
claude mcp add alledito -- alledito-mcp
```

インストール先を調べる必要はありません。仕組みは次のとおり（ランチャは同梱 Node で同梱 `cli.cjs` を起動するだけ。system Node 不要）：

| 形式 | PATH に載るもの | ランチャの実体 |
|---|---|---|
| Windows NSIS（`*_x64-setup.exe`） | インストール先フォルダ（既定 `%LOCALAPPDATA%\Alledito`）を**ユーザ PATH**（`HKCU\Environment\Path`）に追加。インストーラの「詳細」に表示され、アンインストールで除去 | `alledito-mcp.cmd` — 同じフォルダの `node.exe` で `cli.cjs` を実行（Tauri は resources と sidecar をインストール先に**平置き**する） |
| Windows MSI（`*_x64_en-US.msi`） | インストール先（既定 `C:\Program Files\Alledito\`）をユーザ PATH に追加（Windows Installer の Environment テーブル＝アンインストール/失敗時ロールバックで除去） | 同上 |
| Linux `.deb` / `.rpm` | `/usr/bin/alledito-mcp`（sh） | `/usr/bin/slidecraft-node`（同梱 sidecar）で `/usr/lib/Alledito/cli.cjs` を実行。同梱 Node は `node` ではなく `slidecraft-node` という名前で入る — `/usr/bin/node` は distro の `nodejs` パッケージの持ち物で、同名だと system Node のあるマシンで dpkg/rpm がインストールを拒否するため（#527） |
| Linux AppImage | 自動では載らない（マウント先が起動ごとに変わる）。`./Alledito_<ver>_amd64.AppImage --appimage-extract` で展開し、`squashfs-root/usr/bin/alledito-mcp` の**絶対パス**を `command` に登録する | 同上（展開先相対で解決） |

Windows の注意点：

- PATH の反映は**インストール後に新しく開いたターミナル**から（開いたままのターミナルには反映されない）。
- インストール先にあるランチャは `alledito-mcp.cmd` の 1 つだけです（`where alledito-mcp` は 1 件を返します）。macOS 用の sh 版 `alledito-mcp` は Windows には入りません（#537）。
- `alledito-mcp` は `.cmd` ファイルです。クライアントが `.cmd` を直接 spawn できない場合（Claude Code の Windows ネイティブ版で `npx` に `cmd /c` が要るのと同じ事情）は `claude mcp add alledito -- cmd /c alledito-mcp`、mcp.json なら `{"command": "cmd", "args": ["/c", "alledito-mcp"]}` を使ってください。1 行登録で接続に失敗する場合はこの形を試し、結果を Issue で知らせてもらえると助かります。
- ユーザ PATH が極端に長い（約 1,000 文字超）場合、NSIS インストーラは **PATH を壊さないために編集を見送り**、追加すべきフォルダをダイアログで案内します。その場合は手で追加してください。
- ランチャを使わず直接登録するなら `command` = `<インストール先>\node.exe`、`args` = `["<インストール先>\cli.cjs"]`（両方とも同じフォルダ）。

**Claude Desktop（`.mcpb`・#517）** — リリースの Assets に Claude Desktop 用バンドル `alledito-darwin-arm64.mcpb`（macOS Apple Silicon）/ `alledito-win32-x64.mcpb`（Windows x64）が付きます（このファイルが載ったリリース以降）。ダウンロードして Claude Desktop の「設定 → 拡張機能」から入れる（設定画面へのドラッグでも可）と導入され、JSON の手編集は要りません。GUI のテンプレを使うには GUI を起動します。起動の順番は問いません（協働のホストは GUI と一緒に自動で起動・ADR-0040 D1。サーバはツール呼び出しのたびに GUI を探し直す・ADR-0040 D2・#728。Claude Desktop の再起動は要らない）。初めてつなぐときだけ GUI のダイアログで［許可］します（既定は拒否・ADR-0040 D3。許可は資格情報ファイルに覚えるので、起動し直しても再び聞かれない）。許可前の呼び出しは `authorization-pending`、拒否は `authorization-denied`、取り消し後は `authorization-revoked`、GUI の deck をホストへ載せている途中は `host-not-ready` が返ります（どれも `{ok:false, code}`）。中身は MCPB 形式（manifest ＋ `cli.cjs` ＋ **同梱 Node**）で、アプリ本体のインストールとは独立に動きます（Claude Desktop 内蔵の Node には依存しない・ADR-0022）。書き出しは「書類」の Alledito フォルダに保存されます。Linux には Claude Desktop が無いため `.mcpb` はありません。GUI の 協働 パネルにも、この OS 用の `.mcpb` のダウンロードボタンが出ます（最新リリースに無ければその旨を表示）。

**接続診断（`--doctor`・#517）** — 登録したのにツールが見えないときは、登録したコマンドに `--doctor` を付けて実行します：

```bash
alledito-mcp --doctor              # --root <dir> を付ければその scope で起動して確認
```

サーバが**自分自身を stdio で起動**し、クライアントと同じ手順（`server/discover`〔2026-07-28 版の対応を確認〕→ `initialize` → `tools/list`）で話しかけて、応答・版・tools の本数・モード（solo / 起動中の GUI への forward）・`--root` の設定・協働ホスト（GUI の `host.json` の有無と ping 応答・URL・startedAt。ping だけなので GUI に承認ダイアログは出ません。#736）を 1 画面に出します。GUI が起動中でもモードは solo と出ます（GUI へは最初のツール呼び出しで乗り換えるため・#728）。最終行が `結果: OK` なら終了コード 0、どこかで失敗すれば理由（子プロセスの stderr を含む）を出して終了コード 1 です。`--metrics` は診断では無効化されます（診断の呼び出しを記録しないため）。GUI の「接続を確認」ボタン（✨ AI のつなぐ画面 →「接続できない場合」）は、同梱 node ＋ `cli.cjs` でこの `--doctor` を実行して結果をそのまま表示します。

> **v0.5.0 以前**のインストーラにはランチャが入っていません（`.deb` に `/usr/bin/alledito-mcp` は無い）。その場合は上の直接パス指定（Linux: `/usr/bin/node` ＋ `/usr/lib/Alledito/cli.cjs`）か、**ソースからの起動（B）**を使ってください。
>
> Linux で v0.5.0 の `/usr/bin/node` を**直接**登録していた場合、v0.6.0 以降へ更新すると `/usr/bin/node` は同梱されなくなります（#527）。登録を `alledito-mcp` の 1 行に切り替えてください（直接指定するなら `command` = `/usr/bin/slidecraft-node`）。macOS（`Contents/MacOS/node`）と Windows（`node.exe`）の同梱 Node の名前は変わりません。

### B. ソースから起動（開発版）

```bash
npm install
npm run build:mcp        # → dist/mcp/cli.js を生成（esbuild, Node ESM。node_modules は外部化＝リポジトリ内で実行）
node dist/mcp/cli.js      # stdio で MCP サーバとして待機（通常はエージェントが spawn する）
```

登録は `claude mcp add alledito -- node /absolute/path/to/slidecraft/dist/mcp/cli.js` 相当。

> **`build:mcp`（B）** は node_modules を外部化した開発用（リポジトリ内でのみ動く）。**アプリ同梱（A）** は `build:mcp:bundled` で全依存を内包した `cli.cjs`。用途が違うので混同しないこと。

書き出しの既定の保存先は「書類」の `Alledito` フォルダ。`--root <dir>` を渡すと scoped fs 入出力（下記）が有効になる。登録後、エージェントから下記ツールが見える。

---

## 接続モデル — 口は1つ・管制も1つ（アダプティブ・フロント）

エージェント側に登録するコマンドは **`alledito serve`（別名 `alledito mcp`）の1つだけ**。「1アプリに
MCP 設定を複数」書く必要はない（ADR-0033 D2）。このコマンドは常に solo で起動し、**ツール呼び出しのたびに**、
デスクトップ GUI が協働ホストを稼働中か discover（`host.json` を読む。ping は中身が変わったときだけ）し、
状況で振る舞いを変える（ADR-0040 D2・#728。状態遷移は `src/mcp/front-decide.ts`）：

- **GUI 稼働中・solo に deck なし → forward**：サーバ自身がホストへ申し込み（`POST /auth/apply` で AI の
  `clientInfo` を渡し、接続ごとの印 `attachId` を受け取る）と承認（ADR-0040 D3）を行い、その呼び出しから GUI の
  HTTP ホストへ**状態ゼロで中継**する（1 リクエスト＝MCP 2026-07-28 の POST 1 本・ADR-0045 D3）。AI には
  `notifications/tools/list_changed` を送る。deck の真実と undo 履歴は GUI 側の管制（`DocRegistry`）にだけ在り、
  人は編集をライブで見る。`docId` は毎回渡す（省くと `document-not-selected`）。`docId` は AI ごとに出す
  許可の番号で、`new_project`・`open_project`・`use_template`・`request_document` の返り値から得る。**AI に見えるのは
  自分が作った資料と、人が渡した資料だけ**（ADR-0047 D2・下記「資料ごとの許可」）。forward 中は `select_document` は出ない（2026-07-28 は接続ごとの状態を持たないため・ADR-0045 D2）。
- **GUI 稼働中・solo に deck あり → solo のまま**：結果の `note` で「保存してから `close_document` で閉じる」よう
  告げる（solo の deck を持ったまま乗り換えない＝黙って捨てない）。`close_document` は solo にもある（未保存は `force`）。
- **GUI 無し / stale → solo**：同じコマンドが**自前の単一ドキュメント管制**を建てる。著作一式に加えサーバ側
  `undo`/`redo` も効く（ADR-0033 D1）。forward 中にホストが応答しなくなったら `host.json` を読み直し、新しい
  ホストがあればつなぎ直し、無ければ solo（deck なし）に戻って `note` で知らせる。

どちらでも**管制（deck 権威＋undo）は常に1つ**で、モードは利用者が選ばない。

**同じ AI アプリを 2 つ以上開いたとき（#1008・ADR-0047 D1）**：セッションごとのサーバは、それぞれの `attachId` で同時につながる
（許可は AI アプリごとに 1 回のまま）。サーバは終了時に `POST /auth/release` で `attachId` を返す。強制終了で返らなかった分は、
1 つの client ID につき 32 本を超えたところで、最も使われていないものから外す。ホストが知らない `attachId` には
`authorization-expired` を返し、サーバは申し込み直して同じ呼び出しを 1 回だけやり直す（AI には見えない）。

**プロトコルの版（#908・ADR-0045 D3）**：stdio の口は MCP の 2025 版（`initialize` で始まる）と 2026-07-28 版
（`initialize` が無く、各リクエストに版と `clientInfo` を載せる）の両方を受け、AI アプリが話す版でそのまま答える
（`server/discover` には `supportedVersions` を返す）。新しい版で問題が出たときの退避口として、環境変数
`SLIDECRAFT_MCP_PROTOCOL=legacy` を付けて起動すると 2025 版だけを受ける（`server/discover` には -32601 を返し、
AI アプリは `initialize` に戻る）。`--doctor` の `server/discover` 行でどちらで動いているか分かる。`--no-fs` 方針の**狭い意図的例外**は
2 つだけで、どちらも deck 内容には触れない：(1) discovery のための `host.json`（0600）の読取、(2) **資格情報ファイル**
の読み書き — `host.json` と同じフォルダの `mcp-client-<AI アプリ名>-<hash>.json`（0600・AI アプリ名ごとに 1 つ。
client ID と、許可後のクライアント別の秘密を持つ。秘密は送らず nonce への HMAC で示す・ADR-0040 D3）。
許可を一から取り直したいときは、このファイルを消す（次の接続で新しい client ID として申し込む）。

---

## ツール一覧

まず **`get_authoring_guide`** で「このテンプレでの書き方」を受け取ってから著作する。テンプレ base64 が無ければ
`create_template` で生成できる（テーマ3 で自己記述・構造操作・テンプレ調達・per-slide read・次の一手 hints を追加）。

| 種別 | ツール | 内容 |
|---|---|---|
| 入口 | `open_project(dataBase64?, path?)` | `.scft` を読み込み。既定は base64。`--root` scope 起動時は `path`（scope 配下のファイル名）でも渡せる（両方指定はエラー・下記「scoped fs 入出力」）。`{slideCount, diagnostics, contract}` |
| 入口 | `new_project(templateBase64?, templatePath?, markdown?)` | `.pptx` テンプレ＋（任意）Markdown から新規（GUI の Draft と同じ parseMd→distill）。既定は base64。`--root` scope 起動時は `templatePath` でも渡せる（両方指定はエラー）。中身が壊れた `.pptx` は `{ok:false, code:"template-damaged"}` で断る（`use_template` も同じ・#1339）。`{slideCount, diagnostics, contract}` |
| コールド一括 | `bootstrap(docId?)` | **セッション開始時に1回（資料を開く前が最も軽い）**：コールド系（調達・契約）を1レスポンスで返す＝`authoringGuide`・`diagramTypes`・`slidePatterns`・`templateSpecGuide`・`templateCapabilities`・`templates` の各節（内容は同名の旧 `get_*`/`list_*` ツールと deep-equal 同一・R8。ただし `templateSpecGuide` と、資料を開いた後の `templates` は、取りに行くツールの名前だけ・ADR-0051）＋ `next`（次に呼ぶもの）＋ `toolNotes`（ツール説明文から移したツール共通の約束＝docId 解決・opId/expectedRev・0-based・get_slide の返却項目・図/配置の op 文法・構造操作の保持規則。doc 未オープンでも返る・#513）。図タイプ別構文のみ `get_diagram_guide(type)` で個別取得（12種同梱は実測約22,400字のため見送り・#464）。doc 未オープン時は doc 依存節（`authoringGuide`/`templateCapabilities`）が `{ok:false, code}` で埋まり他節は返る。旧6ツールは alias として存続（ADR-0037 D2/D4・ADR-0008 フロア） |
| 調達 | `create_template(spec?, includeBase64?)` | `spec` は `TemplateSpec` の **JSON 文字列**（オブジェクト不可・例 `spec: '{}'`。name＋fonts＋9色 palette・layouts 既定30）からテンプレを生成し `{templateId, name, health, notices}`。欠落は MIDNIGHT preset 補完＋コントラスト自動修正。`templateId` を `use_template` の `id` に渡す。中身（約 5 万トークンの `templateBase64`）は `includeBase64:true` のときだけ付く。`templateId` は Alledito のプロセスが動いている間だけ有効で、新しい順に 100 件まで（ADR-0051 段 2） |
| 調達 | `get_template_spec_guide()` | `create_template` 用 spec の書式ガイド＋MIDNIGHT preset 値 |
| テンプレ派生 | `augment_template(structures?, rule?)` | 開いている doc のテンプレに**無い構造**（`columns-2/3`・`compare-2`・`card-3`・`kpi-3/4`。省略で全部）を、その体裁のまま合成した派生テンプレに差し替える（#568 段 3）。`{changed, added:[{structure,name}], skipped:[{structure,reason}], templateName, overflow:{before,after}}`。元にできない・ゲート不合格は適用せず理由（never-silent）。元テンプレ不変・deck は変えない（undo の外）。**両ツールとも単独・協働の両方で使える**（協働では差し替えたテンプレが GUI にも反映される・#616） |
| テンプレ派生 | `adjust_template(recipe)` | `recipe`（JSON 文字列 `{fonts?,scale?,colors?}`・書式は `bootstrap.toolNotes.templateDerive`）で書体置換・文字サイズ倍率・配色置換（#860。読みにくくなる枠は `colorWarnings`）を掛けた派生テンプレに差し替える（#570 段 3）。毎回「元テンプレ＋レシピ」から 書体置換→倍率→合成 の固定順で作り直すので倍率は重ならない。不正は `{ok:false, code:"invalid-argument"}`。`get_deck_issues` の `overflow-scale-hint` は渡すべき recipe を hints に載せる。実効レシピが今と同じ（`{}` 等）なら `changed:false`＋reason |
| 調達 | `list_templates(query?)` | テンプレ一覧 `{templates:[{id,name,builtin}], total?, note?}`。30 件まで返し、超えた分は `total` と `note` で知らせる。`query` は名前の一部（ADR-0051）。host（GUI が `register_templates` で投入した master レジストリ）が接続済みならそれを、**単独（GUI 未接続の stdio）は組み込みプリセット**（`builtin:true`。`midnight`（#298）と、GUI と同じ id・表示名の 内蔵テンプレート 6 つ `builtin-gijutsu`・`builtin-koubunsho`・`builtin-magazine`・`builtin-pitch`・`builtin-executive`・`builtin-campaign`（#694・#1121）の 7 件）を返す。**`--root` 起動時は `<root>/templates/*.{pptx,potx}` も反映**（`builtin:false`・`id` は `file:` 始まり・`path` にベア名。下記「scope テンプレ discovery」#332）。builtin のみに見える単独では `note` で回避策を案内。id を `use_template` へ |
| 調達 | `use_template(id, markdown?)` | テンプレ（`list_templates` の id、または `create_template` の `templateId`）から**新規プロジェクトを mint**（bytes 不要・GUI の Draft と同じ整形）。単独の組み込み id は、`midnight` が `create_template` と同じハーネス、`builtin-` で始まる 6 つが GUI の出荷テンプレと同じ生成関数 `writePresetTemplate` で生成（R8。書き出す PPTX は GUI 経路と byte-identical・#694）、**`file:` 始まりの id は `--root` 配下 `templates/` のファイルから起票**（#332）。未知 id は never-silent `{ok:false, code:"unknown-template"}`、`file:` で scope 未設定は `scope-not-configured`・不在は `scope-file-not-found`。既存 doc のテンプレ入替ではない |
| 契約 | `get_authoring_guide()` | **著作の入口**：このテンプレのレイアウト名に解決した Markdown 書式・`<!-- col/kpi/step -->`・表/コード・` ```layout ` ブロック（HTML/CSS の安全な部分集合・テーマ色トークン・lucide アイコン名の一覧・#854）・`<!-- note -->` スピーカーノート・本文 budget・`activeReviewRules:[{id,level}]`（`get_deck_issues` と同一レジストリ由来のレビュー規則一覧・#244）＋図/spec ガイドへのポインタ |
| 契約 | `set_review_rules(rules)` | レビュー規則の on/off（#247）。`rules` は `{規則id: "on"|"off"}`（例 `{"density-target":"off"}`・書かない id は現状維持）。下記「レビュー規則の on/off」 |
| 契約 | `get_diagram_types()` | 図の種類メニュー（authorable な13種＝type/label/hint） |
| 契約 | `get_diagram_guide(type)` | 選んだ図タイプの構文＋JSON例（`` ```diagram `` に書く DiagramSpec。他は `` ```mermaid `` で） |
| 契約 | `get_slide_pattern(id?)` | 経営報告でよく使うページの型 16 種（結論と根拠・KPI ダッシュボード・推移と構成・増減要因・要因の分解・予実対比・順位・案の比較・事業ポートフォリオ・優先順位・ロードマップ・課題と対策・承認の依頼・分析と示唆・工程の診断・全体と内訳）。`id` 省略で一覧（どんな問いに答えるページか）、指定でそのまま使える 1 枚分の Markdown と使い方。見本＝`samples/deck-06-report-patterns.md` |
| 読む | `get_deck` / `get_deck_markdown` | deck（DeckIR JSON）/ deck 全体の round-trip Markdown |
| 読む | `get_slide_markdown(index)` | 1スライドの素の Markdown（auto レイアウト解決済み） |
| 読む | `get_slide(index)` | 1スライドの**構造化 read**：resolvedLayout・hasFigure/figureKind・bulletCount・budget・overBudget・**capacity**（`{usedLines, maxLines}`＝本文容量の実測、残容量% = usedLines/maxLines。図/複数本文スライドは null）・**predictedSplit**（`{chunks, boundaries}`＝`split_overflowing_slides` を実行せず何枚に割れるかの dry-run。溢れなければ undefined。予測は distill.ts の実装関数そのものを呼ぶので実行結果と必ず一致・#149）・当該 issues・notes（`<!-- note -->` スピーカーノート本文、無ければ null）・sectionBreak（章扉宣言）・derived（`"toc"`=導出専用の目次スライド、markdown はマーカー 1 行）・markdown（1呼び出しで編集計画） |
| 読む | `get_deck_issues` | 診断＝CONTENT レバー（split/condense/visualize/title）＋本文 `budget`＋次の一手 `hints`。` ```layout ` ブロックは `layout-block-fit`（はみ出し・読めない小ささや薄さ・数字や単語の途中の改行。読めるが小さめ・薄めの文字は info の `layout-block-tight`）と `layout-block-unsupported`（部分集合の外を無視した）で返る。`set_review_rules` で off にした規則があるときだけ `disabledReviewRules`（off の id 一覧）が付く。※ export 可否は `validate_deck` |
| 読む | `get_template_capabilities(layout?)` | テンプレ能力サマリ＋レイアウト一覧（1 件 1 行の要約。読み方は `legend`）＋deck budget。`layout` に名前を渡すと、その 1 件の枠と寸法（ADR-0051） |
| 読む | `get_project_info` | テンプレ名・スライド数・dirty 等 |
| 読む | `get_slide_fix_request(index)` | 修正リクエスト packet（**エージェントが LLM として埋める**） |
| 視覚 | `get_slide_image(index)` | 1スライドの**現在の描画を PNG**（image content）で返す＝AI の視覚デザインチェック用。共有 HTML 描画（フォント埋め込み済・preview/HTML 書き出しと同一の painter）をローカルの Chrome/Edge で撮る。960×540px（700 トークン。16:9 でないテンプレートは同じ画素数で、その縦横比）で、折り返しは 1280×720 の描画と同じ（#850）。ブラウザ調達・閉じ込めは下記「スクショの前提」参照。tool-only（`deck://` ミラー無し・ADR-0008） |
| 視覚 | `get_slide_html(index, full?)` | **AI の接続では、書体と大きな画像を省いて返す**（省いたことはページの先頭に書く・`full:true` で全部入り・ADR-0051）。1スライドの**現在の描画を自己完結 HTML 文字列**で返す＝`get_slide_image` と同一の共有 HTML（script ゼロ・CSP・フォント埋め込み済＝ページが描く文字だけに絞った可変フォント・日本語 1 枚で 110〜170KB 程度、#833）。ローカル Chrome/Edge が無い環境向け＝呼び出し側の任意の手段でラスタ化できる。`slide://{index}/html` リソースにも同じ内容がある |
| 視覚 | `get_deck_image(start?, columns?, maxSlides?, onlyChanged?)` | deck **全枚（または `start` からの範囲）のサムネイルを 1 枚の PNG**（image content＋`{from,count,total,columns,width,height,truncated,nextStart?}` の text 1 行）で返す＝**仕上がり確認は最後にこれを 1 回**（#522・1 枚ずつ `get_slide_image` を呼ぶ 29 往復を 1 往復に）。各セルは `get_slide_image` と**同一の共有描画**を CSS で縮小したもの（第 2 の描画経路なし・R8）で、左上に 0-based index を描く。既定 5 列・最大 30 枚。画像はどのモデルでも縮小されずに読める大きさ（長辺 1,568px・1,568 トークン以内）に収め、セルは 30 枚で幅 236px、20 枚までで約 300px。セルが 200px を下回る指定（少ない列数で多くの枚数など）では、縮めずに載せる枚数を減らす（#851）。載らなかった分は `truncated:true`＋`nextStart` で続きを取る。ブラウザ要件・未検出時の案内は `get_slide_image` と同じ。細部を読むなら `get_slide_image(index)`。**直した後の再確認は `onlyChanged:true`**：この接続でまだ画像として返していない描画のスライドだけを、全枚シートと同じセル寸法で返す（`{onlyChanged, total, changed:[index…], unchanged, remaining, …}`）。描画は決定論なので「変わった」は描画マークアップのハッシュで厳密に判定する（並べ替えだけのスライドは再送しない・目次など他の編集で描画が変わったスライドは再送する・ノートだけの変更は再送しない）。変化が無ければ画像なし・ブラウザ起動なし。`get_slide_image` と通常の `get_deck_image` で返した描画も「見せた」に数える。`start` とは併用不可 |
| 視覚 | `get_deck_html(start?, columns?, maxSlides?, full?)` | **AI の接続では `get_slide_html` と同じく軽い版**で、約 45,000 字に収まる枚数だけ載せる（続きは `nextStart`・枚数を指定したときはそのまま）。 `get_deck_image` と同一のコンタクトシートを**自己完結 HTML 文字列**で返す（`{html, from, count, total, columns, width, height, truncated, nextStart?}`・script ゼロ・CSP・フォント埋め込み済）。ブラウザ無し環境向け |
| 視覚 | `get_image_grid(index, image?)` | スライドの画像（描かれている範囲・`cover` なら見えている切り抜き）に **10% 刻みの目盛り**を重ねた PNG（#858）。スクショの中の部品を赤丸・赤枠で示すとき、だいたいの点（x%, y%）をここで読み取って `snap_mark` に渡す。`image` はスライド内の何枚目の画像か（1 から・既定 1）。ブラウザ要件は `get_slide_image` と同じ |
| 視覚 | `snap_mark(index, x, y, image?, shape?, label?, prefer?)` | だいたいの点（描かれた画像の x%, y%）→ その下の **UI 部品の外形にぴったりの `<!-- mark: … -->` 行**（`{line, box, snappedTo, next}`・#858）。画素から決める: 部品の塗り（ボタン・入力欄・行・カード。枠線も含む）／ボタンの文字を指したらボタン／ページ上のリンク・ラベル・アイコンはその文字・アイコンの範囲。`prefer:"text"` で部品の中の文字だけ、`"part"` で部品全体。返った `line` を画像の行の直後に足して `set_slide_markdown`。PNG はブラウザ不要、他の形式は `get_slide_image` と同じブラウザで一度描いて読む。部品も文字も無い所は `mark-snap-failed`、画像が無い／枚数外は `mark-no-image` |
| 編集(内容) | `set_slide_markdown(index, markdown)` | 1スライドを差し替え（図/mermaid 自動保持・zod 検証・不正は never-silent 拒否）。`markdown` が ops の JSON 配列（`setField`／`setCell`／図の `nodeUpdate` 等）なら GUI と同じ `routeSlideEdit` で差分適用し、応答に `route`・`skipped`・`notices` を足す（op の系統を混ぜた配列は `{ok:false, code:"invalid-argument"}` で拒否しスライドは変えない・error に混在した系統名・#764。1 系統の中で形式が不正な配列〔キーの欠け・値の範囲外・不明な op〕も同じく拒否し、error に何番目の op の何が不正か・#776）。配列全体を ` ```json ` 等のフェンス 1 つで囲んでも ops として受ける。`skipped` は効かなかった op の**数**（number。`apply_design_intent` の `skipped` は理由つきの配列で、同名だが型が違う）。op の語彙は `bootstrap` の `toolNotes.slideEdit`（#714） |
| 編集(内容) | `set_deck_markdown(markdown)` | ⚠ deck 全体を置換（図は保持されない・1枚だけなら set_slide_markdown / insert_slide） |
| 編集(内容) | `split_overflowing_slides()` | 決定論レバー：溢れた本文スライドを全部、フォント縮小なしで分割（自動では実行されない・ADR-0053）。`changedSlides`（新 index）を返す |
| 編集(内容) | `convert_bullets_to_table(index)` | 決定論レバー：key-value 箇条書き → GFM 表。対象なしは `{ok:true, changed:false, status:"not-applicable"}` |
| 編集(内容) | `set_slide_diagram(index, source, format, placeholderIdx?, figure?)` | `source` は DiagramSpec(yaml/json)/Mermaid の **JSON/YAML/Mermaid 文字列**（オブジェクト不可・例 `source: '{"type":"flowchart","nodes":[...],"edges":[...]}'`）。図ありは置換、**text スライドは body 領域へ追加**（`created` で判別）。図が 2 つ以上のスライドは `figure`（図・Mermaid を出現順に 1 始まり）で何番目を置換するか指定（範囲外は拒否・追加は `set_slide_markdown`）。**`figure` 省略時は最初の図（diagram）、無ければ最初の Mermaid**＝番号 1 とは限らない（`[Mermaid, 図]` のスライドで省略すると 2 番目の図が置換される。Mermaid を替えるなら `figure: 1`）。Mermaid はブラケット `A[label]` が必要 |
| 編集(内容) | `apply_design_intent(index, intent)` | `intent` は ops 配列の **JSON 文字列**（オブジェクト不可・例 `intent: '[{"op":"relayout","direction":"LR"}]'`）で**空間意図**：`regionSplit`(text-left/right/diagram-only)/`emphasize`(nodeId)/`relayout`(TB/LR/RL/BT)。図を持つスライドのみ・`changed`/`skipped` で結果が分かる |
| 構造 | `insert_slide(index, markdown, position?)` | index の前/後に1枚挿入（他スライドの図は保持＝set_deck_markdown と違い surgical） |
| 構造 | `delete_slide(index)` | 削除（最後の1枚は never-silent 拒否・`deletedMd` を返す） |
| 構造 | `move_slide(fromIndex, toIndex)` | 純並べ替え（図/レイアウト保持・from===to は no-op） |
| 構造 | `duplicate_slide(index, position?)` | 複製（structuredClone で図/表/コードを byte-identical に） |
| 検証 | `validate_deck` | deck 検証＋`exportReadiness`（変換不能 mermaid スキャン） |
| 保存 | `save_project(filename?, includeBase64?)` | `.scft` を生成。`--root` scope 起動時は scope 配下へ書き出し `{path}`（下記「scoped fs 出力」）。既定の保存先は下記「ファイルの受け取り方」 |
| 出力 | `export_pptx(onUnsupportedMermaid?, charts?, filename?, includeBase64?)` | `.pptx` を **native-vector で headless 生成**。`includeBase64:true` なら `{dataBase64, skipped}`。`--root` scope 起動時は `{path, skipped}`。SVG 画像のあるスライドは `svgOnly: {slides, note}`（0 始まり）で知らせる（SVG を読めないアプリでは空白になる）。`charts: "native"` で pie/xychart/scatter/radar をネイティブ chart にし `charts: {native, shapes}` を足す（下記） |
| 出力 | `export_pdf(onUnsupportedMermaid?, filename?, includeBase64?)` | deck を **PDF** に書き出す（1 スライド 1 ページ・13.33×7.5in・文字は選択／検索可・ノートは入らない）。`includeBase64:true` なら `{dataBase64, pages, skipped}`。`--root` scope 起動時は `{path, pages, skipped}`。描くのは `get_slide_image` と同じ共有描画で、ローカルの Chrome/Edge が要る（下記「スクショの前提」。未検出は `browser-not-found`）。文字がページの下端で切れるスライドがあるときだけ、`cutText: {slides, note}` が付く（`slides` は 0 始まり。`export_png` も同じ） |
| 出力 | `export_png(onUnsupportedMermaid?, filename?, includeBase64?)` | 全スライドを 1 枚ずつ **PNG**（16:9 は 1920×1080。4:3 などのテンプレートは同じ倍率で、その縦横比）にし、`slide-01.png` からの連番で **ZIP 1 つ**に書き出す（人に渡す画像。AI の見た目確認は `get_deck_image`／`get_slide_image`）。返すのは `{path, slides, width, height, skipped}`（拡張子は `.zip`。保存先は下記「ファイルの受け取り方」）。`includeBase64:true` なら `path` の代わりに `dataBase64`。その大きさが 9.5MB を超えるときは、接続が切れる前に `scope-not-configured` で断って代わりの方法を案内する。ブラウザの前提は `export_pdf` と同じ |
| lifecycle | `list_documents(docId?)` / `request_document(shareCode?, reason?, requestId?)` / `close_document(docId)` / `undo` / `redo` | 複数ドキュメント lifecycle＋サーバ側 undo/redo。各ドキュメント行/戻りに `contract` 同梱。**資料の 3 本は collab 専用**（solo は常に 1 doc。solo にあるのは `close_document` だけ・ADR-0037 D2／#465）。AI の `list_documents` は渡した `docId` の資料だけを返し、省くと空の一覧と `hint` を返す。`request_document` と AI の `close_document` は下記「資料ごとの許可」。資料を切り替える `select_document` は AI には出ない（GUI の 2025 版の口だけ）。**`undo`/`redo` は solo でも登録され本当に効く**（ADR-0033 D1） |
| 選択の共有 | `get_user_focus(docId)` | 協働のみ：渡した `docId` の資料を利用者が GUI で見ているとき、その題名と選んでいるスライド（0-based `indices`・フォーカス中の `primaryIndex`）。「このスライド」と言われたらまずこれを読む。GUI の報告が無い・利用者が別の資料を見ているときは `focus:null` と `reason`・`hint`（許可の無い資料の題名や番号は返さない）。GUI 側は選択が落ち着いたら（約 300 ms）`report_focus`（GUI 専用）で報告する（[#847](https://github.com/zyuuryuu/slidecraft/issues/847)・[ADR-0042](adr/0042-ai-app-first-collaboration.md) D3） |
| 依頼メモ | `list_request_memos(docId, includeResolved?)` / `resolve_request_memo(memoId, resolution?)` | 協働のみ：利用者がスライドに付けた AI 宛ての依頼メモ（例「ここを図にしたい」）を一覧で読み（既定は open だけ・`slideIndex`・`slideTitle`・`text`・`docTitle`）、片付けたら完了にする（`resolution` に何をしたかを一言・本文は変えられない）。メモは挿入・移動・削除・複製・undo の後も同じスライドを指す。そのスライドが消えた・丸ごと置き換えで決められないときは `slideIndex:null`（`slideTitle` は元のタイトル）。共有していない文書のメモは見えない。付ける・消すのは GUI 専用の `add_request_memo` / `remove_request_memo`。ホストの起動中だけ持つ（PPTX・`.scft` には出さない）（[#862](https://github.com/zyuuryuu/slidecraft/issues/862)・[ADR-0042](adr/0042-ai-app-first-collaboration.md) D3） |
| AI の変更（GUI 専用） | `list_ai_changes(docId)` / `get_ai_change(changeId)` / `revert_ai_change(changeId? \| batchId?)` | GUI のみ：AI 接続の変更を起きた順に一覧し（`batchId`＝AI の 1 回の作業・今の位置・`status`＝applied / reverted / changed-later・`canRevert`）、変更前後の Markdown を見せ、1 件またはまとまりごとに戻す。戻すのはそのスライドだけで、後の変更は残る。そのスライドが後から変えられていれば `changed-later` で断る。戻しも通常の確定（undo できる）（[ADR-0042](adr/0042-ai-app-first-collaboration.md) D4・[設計メモ](design/ai-change-list.md)） |
| host 専用(GUI) | `register_templates(templates[])` | GUI のみ：webview の master レジストリを host へ投入（`{id,name,builtin,bytesBase64}` の配列・呼ぶ度に全置換）。許可済みの AI の最初の呼び出しのときに送り、その後は取り込み・削除のたびに送り直す（#1318）。AI ロール・solo には非公開（solo は GUI が繋がらずレジストリの投入元が無い）。これで AI が `list_templates`/`use_template` で選べる |

### レビュー規則の on/off（`set_review_rules`・#247）

密度の目安（`density-target`）のように、資料の性質によっては要らない指摘がある。`set_review_rules({rules:{"density-target":"off"}})` で切った規則は、`get_deck_issues`・各 mutation の `diagnostics`・`get_slide(index)` の issues・`get_slide_fix_request` に出なくなり、`get_authoring_guide` の `activeReviewRules` では当該 id の `level` が `"off"` になる（どちらも `REVIEW_RULES` と同じ off 集合からの射影＝食い違わない）。`get_deck_issues` には `disabledReviewRules` が付き、何が off かが分かる。状態は**そのドキュメントのセッション内だけ**（deck には保存しない＝`save_project`/`export_pptx` に載らず、rev・undo の対象でもない）。既定は全 on で、何も off にしていなければ診断は従来と同一。未知の id は何も変えずに `{ok:false, code:"invalid-argument"}` で拒否する（有効な id は `activeReviewRules`）。0.7.0 で外した日本語の書き方の規則（`touten-used`・`kuten-used`・`long-bullet`）だけは、前からの AI が渡しても拒否せずに無視する。戻り値は `{ok, changed, disabledReviewRules, activeReviewRules}`。

### mutation の戻り（統一 envelope）

決定論 mutation（set_slide_markdown / set_deck_markdown / split / convert / set_slide_diagram / apply_design_intent /
insert / delete / move / duplicate）は**1つの兄弟 envelope**を返す：

```
{ ok: true, changed: boolean,          // changed:false = no-op（rev を進めない・deckChanged を出さない）
  beforeMd?, afterMd?,                  // 単一スライド op
  diagnostics: DeckIssue[], budget?,    // 編集後の診断＋本文容量
  still?, otherIssues?,                 // AI の接続だけ：伝え済みで残っている課題の番号と id／ほかの警告の件数
  hints: NextStepHint[],                // 次の一手（下記）※ server 層で付与
  skipped?, changedSlides?, created? }  // op 固有（design intent / split / set_slide_diagram）
```

**AI の接続（単独起動・協働の AI 側）では、まだ知らないことだけを返す**（ADR-0051・`src/mcp/lean-results.ts`）：`beforeMd` と `budget` は付かない。`afterMd`／`insertedMd` は渡した Markdown と違う形で入ったときだけ付き、
同じなら選ばれた `layout` を返す。`hints` は同じ手を 1 度だけ、理由の文なしで載せる（`get_slide_fix_request` は載せない）。GUI の接続は上の形のまま。

**課題の文は、AI の接続に 1 度だけ送る**（[ADR-0054](adr/0054-issues-told-once.md)・`src/mcp/issue-teller.ts`）。

| いつ | 返すもの |
| --- | --- |
| 編集 | `diagnostics`＝`level` が `warn` の課題のうち、その編集で増えたものと、触ったスライドのまだ伝えていないもの（`{slideIndex, alsoOn?, id, message}`）。伝え済みで触ったスライドに残っているものは `still: [{slideIndex, id}]`。ほかの警告は `otherIssues` の件数 |
| 資料を開いた・作った、`get_deck_issues` | 全部。同じ文は 1 件にまとめて `alsoOn` に番号を並べ、`warn` を先に、`level`（`warn`＝必ず直す／`info`＝見ておくとよい）を付ける |

**hints**（決定論・同じ deck→同じ hints）：`{ slideIndex, tool, reason, args? }`。overflow→`get_slide_fix_request(index)`（1 枚につき 1 回）、
key-value→`convert_bullets_to_table(index)`、枠に収まらない文字/タイトル無し→`get_slide_fix_request(index)`、枠が足りずに消える内容（`unbound-content`）が
テンプレの強化で入るとき→`augment_template`（1 回）。

### ファイルの受け取り方（ADR-0051 段 3）

`export_pptx`・`export_pdf`・`export_png`・`save_project` は、AI の接続ではファイルに保存して場所を返す。

| 起動のしかた | 保存先 | 返るもの |
| --- | --- | --- |
| 既定（単独起動・協働とも） | 利用者の「書類」（ドキュメント）の `Alledito` フォルダ。最初の書き出しで作る。**同じ名前があれば上書きせず**「名前 (2).pptx」にする | `{path, file}`（`file` は利用者に伝える普通のパス） |
| `--root <dir>` | `<dir>`（下記「scoped fs 入出力」。同じ名前は上書き） | `{path}` |
| `--no-fs` | 書かない | `{ok:false, code:"no-output-folder"}`（受け取る手段を知らせる） |

`includeBase64:true` なら、どれでもなく中身（`dataBase64`・数万トークン）を返す（`--root` のときは無視）。GUI の接続はこれまでどおり `dataBase64` を受け取る。
「書類」の場所は OS に聞く（Windows の OneDrive への移動や、Linux の「ドキュメント」という名前に合わせる）。ファイルを渡せなかった `save_project` は「保存済み」にしない。

### 資料ごとの許可（協働のみ・ADR-0047 D2/D3）

- 許可は「どのアプリが・どの資料を」の組で、番号（`doc_…`）を `docId` に渡して使う。番号を知っているだけでは足りず、
  呼び出しのたびに、許可を受けたアプリの接続かどうかと期限（最後に使ってから 24 時間）を確かめる。
  ホストを起動し直すと、すべての許可が切れる。
- **共有コードで受け取る**: 人が GUI の「AI に共有」で作った文に `share_…` が入っている。`request_document({shareCode})` で
  `{docId, title, slideCount, rev, contract}` が返る。10 分以内・1 回限り。
- **頼む**: `request_document({reason})` を呼ぶと、人の画面に確認が出る。待っている間は `document-request-pending`
  （文中の `requestId` を付けて呼び直す）、渡さなかったときは `document-access-denied`（頼まれない限り、もう一度求めない）。
- `close_document` は AI の許可を返すだけで、資料は人の手元に残る。
- 1 つの許可を 2 つの接続が交互に使うと、GUI の「許可したアプリ」に印が出る（起動し直しでは出ない）。
- 読むだけのツールには `readOnlyHint:true`、足すだけのツールには `destructiveHint:false`（MCP の tool annotations）を付ける。AI アプリの
  確認画面のための目安で、守りではない。
- GUI 専用: `decide_document_request`・`create_share_code`・`revoke_document_permission`・`end_document_sharing`。
  AI の接続には出ない（AI が人の代わりに答えられない）。

### エラー契約

- **ドメイン拒否** → `{ ok: false, error }`（JSON・`isError` は付かない）。例：不正 Markdown、変換不能 Mermaid、
  最後の1枚削除、図の配置先なし。`convert_bullets_to_table` の「対象なし」は失敗ではなく `{ok:true, changed:false, status:"not-applicable"}`。
- **ガード拒否** → `{ ok: false, error, code }`（JSON・`isError` は付かない）。例：範囲外 index（`code:"index-out-of-range"`）、
  プロジェクト未オープン（`code:"project-not-opened"`）、`docId` の指定なし（`code:"document-not-selected"`）、
  許可の無い `docId`（`code:"document-not-shared"`。無い・期限切れ・取り消し・別のアプリの番号を区別しない）、使えない共有コード（`code:"share-code-invalid"`）。
- **知らない変更の上への書き込み（協働の AI・ADR-0047 D4）** → `{ ok: false, code: "slide-changed", error, slides: [{index,title}], changed: [{index,markdown}] }`：
  その会話が最後に読んだ後に、利用者か別の会話が対象のスライドを変えた（番号がずれた場合も含む）。資料は変わらない。
  `slides` は今の一覧、`changed` は今の中身なので、確かめてから呼び直せる。`set_deck_markdown` は 1 枚でも変わっていれば断る。
  読んだことになるのは本文を返すツール（`get_deck`・`get_deck_markdown`・`get_slide`・`get_slide_markdown`・`get_slide_fix_request`）。
- **他者の変更の取り消し（協働の AI）** → `undo`／`redo` が `{ ok: false, code: "undo-not-yours", error }`。AI が戻せるのは自分の変更、
  やり直せるのは自分が取り消したものだけ。`code` は機械可読な理由で、ガード拒否にのみ付く（ドメイン拒否には付かない）。
- **未モデル化クラッシュ** → `isError: true`（本文はメッセージ文字列）。想定外の例外のみ（ガード/ドメイン拒否は上記の通り `{ok:false}` で返る）。
- **楽観ロック（host）** → `{ ok: false, stale: true, expectedRev, currentRev, docId }`：`expectedRev` が現在 rev と
  不一致＝別の編集が先着。クライアントは再取得する。

> 契約：拒否は全て `{ok:false}`（ドメイン＝`error` のみ／ガード＝`error`＋`code`）で返り、`isError:true` は未モデル化クラッシュ専用。
> engine/session の直接呼び出しはガードで throw（`GuardError`）するが、MCP サーバの `fail()` が envelope に変換する。

**成功側の判定（Issue #246）**：**成功 = `{ok:false}` でも `isError:true` でもない**。この1行だけで
全ツールの成否判定が閉じる — `create_template`/`close_document`/mutation 系のように payload に
`ok` フィールドがある場合は `ok:false` かどうかを見ればよく、`run()` を通る read 系（`get_deck` 等）と
`export_pptx` は payload をそのまま返し `ok` キー自体を持たない＝`ok:false` が無い時点で成功。read 系に
`ok:true` を後付けで巻かない方針（下記リソースの節と対称・巻くと `deck://current` 等のミラー等価が
崩れる）。判定を機械化したい場合は `src/mcp/result-contract.ts` の `isOk(result)` を使う（生 payload・
`CallToolResult` のどちらを渡しても同じ規約で判定する）。

---

## リソース（read-only state）

deck の状態は **MCP resource** としても公開する。tool を連打せず `resources/read` で
現在状態を取得できる（同じ engine セッションなので**常に最新の編集を反映**）。

これらは `get_deck` / `get_deck_markdown` / `get_deck_issues` / `get_template_capabilities` /
`get_project_info` / `get_slide_markdown` の各ツールと**同じ読み取りのミラー**。resource を
自律的に読めるクライアントでは resource が正、resource 非対応・人手添付しかできない
クライアントでは tool が確実な経路（どちらも残す＝削らない方針）。

| URI | 内容 | mime |
|---|---|---|
| `deck://current` | DeckIR（構造化 JSON） | application/json |
| `deck://markdown` | deck 全体の Markdown | text/markdown |
| `deck://issues` | 診断（レバー付き課題一覧） | application/json |
| `deck://capabilities` | テンプレートの能力＋レイアウト一覧 | application/json |
| `deck://info` | プロジェクトのメタ（テンプレ名・枚数・dirty） | application/json |
| `slide://{index}/markdown` | 1スライドの Markdown（`resources/list` で開いた deck の枚数分を列挙） | text/markdown |

プロジェクト未オープンで read すると、エンジンの「開かれていません」エラーが返る
（空 deck を偽装しない＝never-silent）。

---

## 定型の依頼（MCP プロンプト・#847）

AI アプリで選べる定型の依頼を MCP の `prompts` として出す（全プロファイル）。本文は利用者の発話として会話に入り、
手順をツール名で示す。どの AI アプリがどう見せるか（スラッシュコマンド・添付メニューなど）はアプリによる。

| 名前 | 引数 | 中身 |
| --- | --- | --- |
| `make_deck` | `request?` | 依頼や原稿からデッキを作る。**作る前に章立てを示して了承を待つ** → `set_deck_markdown` → `get_deck_issues` とレバーで直す → `get_deck_image` で確認 |
| `fix_selected_slides` | `instruction?` | `get_user_focus` で選択を確かめ（使えなければスライドを聞く）、依頼メモを `list_request_memos` で読み、`get_slide_fix_request` → `set_slide_markdown` → `get_slide_image`、片付けたメモを `resolve_request_memo` |
| `review_deck` | なし | `get_deck_issues` と依頼メモ（`list_request_memos`）→ 決定論レバー → 残りを書き直す → 直したこと・直せなかったことを報告、片付けたメモを `resolve_request_memo` |

## 典型的なループ（エージェント視点）

0. テンプレを調達：既存 `.scft` を base64 化して `open_project`、または `.pptx` を `new_project`。bytes が
   無ければ `create_template()` → 返った `templateId` を `use_template` の `id` に渡す。
   `list_templates` → `use_template(id, markdown?)` で選ぶのが最短（bytes を運ばない）：host（GUI 協働）では
   登録済みテンプレを、**単独（GUI 未接続）でも組み込みプリセット**（`midnight` と、GUI の内蔵テンプレート 6 つ）を一覧できるので同じ流れで着手できる。
   サーバが `--root <dir>` scope で起動していれば、base64 の代わりに `open_project({path})` /
   `new_project({templatePath})` で scope 配下のファイルを直接開ける（下記「scoped fs 入出力」）。
1. 開いた戻りの `contract`（レイアウト名・区切り・budget・ポインタ）を読み、`get_authoring_guide` で全書式を、
   図を入れるなら `get_diagram_types` → `get_diagram_guide(type)` で構文を得る。
   **往復を減らすなら、資料を開く前に `bootstrap()` 1回**（開いた後は `get_authoring_guide` だけ読む）で 0〜1 のコールド読み（書式・図メニュー・spec ガイド・能力・テンプレ一覧）を
   まとめて受け取れる（ADR-0037 D2・ADR-0051）。
2. 著作/編集：`set_slide_markdown(i, md)` で1枚ずつ（budget 内に収める）、構造は `insert_/delete_/move_/duplicate_slide`、
   図は `set_slide_diagram`（text スライドにも追加可）。1枚の状態は `get_slide(i)` で構造化して把握。
3. mutation の戻りの `hints`（次の一手）に従う：key-value→`convert_bullets_to_table(i)`。
   `diagnostics` の課題は、文に書かれた直し方で Markdown を書き直す（書き直す前の内容と制約をまとめて読みたいときは `get_slide_fix_request(i)`）。
   一通り済んだら `get_deck_issues` を 1 回。
4. `validate_deck` で `exportReadiness` を確認。
5. `export_pptx`（または `save_project`）でファイルにする。保存先は「ファイルの受け取り方」。返った `file` を利用者に伝える。
   サーバが `--root <dir>` scope で起動していれば、代わりに `{path}` が返る（下記「scoped fs 入出力」）。

> エンジンが「正しいレイアウト・フォント維持・テンプレ準拠」を保証するので、エージェントは
> **内容に集中**できる。これが harness-over-model の狙い。

---

## PPTX 出力の制約（headless）

- 13 種の authorable ネイティブ図（`VALID_TYPES`）と表は **編集可能な PPTX シェイプ**として出る（ラスタライザ不要）。
- 変換可能な Mermaid は自動でネイティブ図になる。
- **変換不能な Mermaid（gitGraph / sankey / C4 等）は headless では描けない**ため、
  `export_pptx` は既定で **reject**（無言消失させない）。`onUnsupportedMermaid: "skip"` を
  渡すと当該スライドを省略し `skipped` で報告する。`validate_deck` の `exportReadiness` で事前に分かる。
- **グラフのネイティブ出力（`charts: "native"`・#554）**：既定 `"shapes"` はグラフも図形で出す（従来と
  byte-identical）。`"native"` を渡すと `pie`（ドーナツを含む）/ `xychart`（棒・折れ線・面・混在・積み上げ・横棒・増減の内訳）/ `scatter`（散布図・バブル）/ `radar` を PowerPoint の
  ネイティブ chart（埋め込みワークブック付き＝受け手が「データの編集」で数値や色を直せる）として出し、位置と
  大きさは図形版と同じ矩形を使う。対象外の図（flowchart 等）とデータの無いグラフは図形のまま出て、結果の
  `charts: {native, shapes}` に件数が載る（黙って変わらない）。**プレビュー・HTML・`get_slide_image` は図形描画の
  まま**なので PowerPoint 上の見た目とは**近似**（ネイティブ chart は PowerPoint が描く）。

---

## scoped fs 入出力（`--root`・ADR-0035）

大きい `.pptx`/`.scft`（テンプレ／画像入りデッキ）を base64 で往復すると **+33%** の肥大化が MCP チャネルと
上流 AI のコンテキストを圧迫する（#299 実機フィードバック）。`alledito serve --root <dir>` で起動すると、
入出力とも base64 の代わりに **`<dir>` 配下のファイルで受け渡し**できる：

- **出力**（段階1・PR #304/#305）：`export_pptx` / `save_project` は `<dir>` 配下へファイルを書き、参照
  （`{path}`）を返す。
- **入力**（段階3）：`open_project` / `new_project` は `<dir>` 配下のファイルを直接読み込める
  （`open_project` の `path`／`new_project` の `templatePath`）。

- **opt-in・非破壊**：`--root` を渡さないときの入力は従来どおり base64。出力は上の「ファイルの受け取り方」
  （AI の接続では `includeBase64:true` のときだけ `{dataBase64}`・ADR-0051）。
- **スコープは 1 ディレクトリに封じる**：`--root` に渡したディレクトリの**実体パス**（symlink 解決済み）だけが
  読み書き対象。`../` traversal・絶対パス・サブディレクトリ・symlink 越えは**すべて拒否**（`{ok:false,
  code:"scope-violation"}`・never-silent）。ファイル名は拡張子（`.pptx` / `.scft`）込みのベア名のみ許可。
  読み取り側は symlink を**内向き（scope 内を指す）でも**拒否する（情報漏洩防止の対称ハードニング — 「scope
  内のファイルだけを渡している」という前提を symlink で崩させない）。
- **出力の `filename` は任意**：省略するとテンプレ名/タイトルとタイムスタンプから自動生成。返り値は
  `{path: "file://<root>/<filename>"}` — **絶対** file URI（`<root>` は `--root` の実体パス）。
  `file:///<filename>` のような bare 形式は RFC 8089／`new URL()` 解釈では「絶対パス `/<filename>`」になり
  fs ルート直下を誤って指すため使わない。標準パーサ（`new URL(path).pathname` / Node の
  `fileURLToPath(path)`）でそのまま実ファイルに解決できる。`root` は呼び出し側が自分で渡した `--root` の
  値なので、絶対パスの echo はリークにならない。`includeBase64:true` では
  代わりに `dataBase64` が現れる（両方が同時に返ることはない）。
- **入力の `path`／`templatePath` はベア名**（出力の `filename` と同じ形式）：scope 直下のファイル名を渡す
  （`save_project` が返す絶対 `path` をそのまま渡すのではなく、書いた時の `filename` を渡す — write→read の
  往復例は下記）。
- **base64 とパスは排他**：両方指定は `{ok:false, code:"ambiguous-input"}`。どちらも未指定は
  `{ok:false, code:"missing-input"}`。scope 未設定なのにパスを渡すとエラー（`code:"scope-not-configured"`）
  ＝黙って無視しない。存在しないファイルは `code:"scope-file-not-found"`。
- data plane は **fs（`--root`・入出力とも）→ base64**（fs を使えない時）の 2 段。loopback binary 配信（②）は
  **不採用**（forward 経由の AI は token を持てず届かず、他は fs で足りる＝ADR-0035 addendum）。

```bash
alledito serve --root /path/to/scope   # scoped fs 入出力を有効化
```

write→read の往復例（同じ `--root` で動くエージェント/セッション間で完結）：

```
save_project({filename: "deck.scft"})       → {path: "file:///path/to/scope/deck.scft"}
open_project({path: "deck.scft"})           → {slideCount, diagnostics, contract, docId}
```

### scope テンプレ discovery（`--root/templates/`・#332）

GUI 非依存の stdio クライアント（Cursor・Claude Code CLI 単体）は `register_templates`（GUI 専用）の投入元が
無いため、`list_templates`/`use_template` が組み込みプリセットにしか届かず、**自分の `.potx` テンプレが実質
使えない**という体験になっていた。`--root` 起動時に **`<root>/templates/*.{pptx,potx}` を規約ディレクトリとして
スキャン**し、レジストリに合流させることでこれを埋める（GUI の register_templates とは独立経路。`--root` は
solo 時のみ有効＝live host へ forward 中は無効なので両者は共存しない）。

- **一覧**：`list_templates()` は builtin プリセットに続けて `{id:"file:<name>", name:"<stem>", builtin:false,
  path:"<name>"}` を返す。`path` は `new_project(templatePath)` がそのまま受けるベア名（両入口を相互参照できる）。
- **起票**：`use_template({id:"file:<name>", markdown?})` は `<root>/templates/<name>` を読んで mint。既存の
  `templatePath` 読み込みと同じ `fs-scope.ts` ハードニングを踏襲＝ベア名のみ・拡張子 allowlist（`.pptx`/`.potx`）・
  symlink 非追従（`O_NOFOLLOW`）・`../`/絶対パス拒否。scope 未設定で `file:` は `scope-not-configured`、不在は
  `scope-file-not-found`、symlink や不正名は `scope-violation`（すべて never-silent）。
- **専用サブディレクトリの理由**：`export_pptx`/`save_project` は `<root>` 直下へ `.pptx`/`.scft` を書くため、
  直下スキャンだと出力デッキがテンプレに紛れる。`templates/` に閉じることでこれを避ける。
- **note（Never-silent 案内）**：discovery が空（builtin のみ）の単独起動では、`list_templates` の `note` に
  「`--root` 配下 `templates/` に `.pptx`/`.potx` を置けば一覧に出る／`new_project(templatePath)` で直接指定」
  と回避策を添える。

```bash
alledito serve --root /path/to/scope        # <scope>/templates/*.{pptx,potx} が list_templates に出る
```

```
list_templates()                              → {templates:[{id:"midnight",…,builtin:true},
                                                             {id:"file:tech-report.potx", name:"tech-report",
                                                              builtin:false, path:"tech-report.potx"}]}
use_template({id:"file:tech-report.potx"})    → {slideCount, diagnostics, contract, docId}
```

---

## スクショの前提（`get_slide_image` / `get_deck_image` のブラウザ）

`get_slide_image` は「AI が自分の編集で崩れていないか」を視覚確認するための任意機能（#109）。`get_deck_image`（#522・
全枚を 1 枚の格子画像で）も同じ前提・同じ rasterizer・同じ未検出時の案内で動く。撮る対象は
**共有 HTML 描画そのもの**（`SlideCard` の SSR＝preview / HTML 書き出しと同一の painter・フォント埋め込み済）で、
第2の描画経路は作らない＝WYSIWYG 単一源。ラスタ化は近似ライブラリでなく**ブラウザのネイティブ描画**で行う。

- **ブラウザは調達しない**：マシンに既にある **システムの Chrome/Edge だけ**を使う。**同梱も自動ダウンロードも
  しない**（固定版を抱えると陳腐化した＝既知の穴が開いたブラウザを配ることになる。内蔵 AI の pinned-DL＝ADR-0017 は
  ブラウザには適用しない）。探索順：環境変数 `SLIDECRAFT_BROWSER`（明示パス）→ システム Chrome/Edge。
- **未検出は never-silent**：黙って空画像を返さず `{ok:false, code:"browser-not-found"}` で「Chrome を入れて／
  `SLIDECRAFT_BROWSER` でパス指定を」と案内する。スクショが無くても**本体の著作は成立**（丁寧に劣化）。
- **閉じ込め**：使い捨てプロファイル・拡張/sync オフ・**ネット遮断**（外部リクエストが飛ばないことをテストで担保）。
  サンドボックス既定 ON（root コンテナ向けに `SLIDECRAFT_BROWSER_NO_SANDBOX=1` の明示 opt-out）。ページ側 CSP で
  JS ゼロ（`script-src 'none'`）。
- **確認用の画像では、ブラウザを少しの間だけ使い回す**（#852・`src/mcp/shot-browser.ts`）：起動と終了が 1 枚の時間の大半だったため、
  最後の画像から 2 分は同じブラウザを使う。画像ごとに新しい閉じた領域（Cookie・キャッシュなどを共有しない）を作って 1 回で捨てる。
  使わなければ 2 分で、サーバーが終われば同時に終了し、使い捨てプロファイルも消す（強制終了で残った分は次の起動時に消す）。
- **PDF（`export_pdf`・GUI の「📕 PDF」）と PNG の ZIP（`export_png`・GUI の「🖼 PNG（全スライド）」）も同じブラウザ・同じ閉じ込めで作る**（`src/mcp/pdf-print.ts`）。開く HTML は
  `about:blank` に流し込むので `file://` の権限を持たず、手元のファイルを取り込めない。ページのスクリプトも動かさない。
  GUI は「🌐 HTML」と同じ HTML を同梱の `cli.cjs --print-pdf`／`--print-png` に渡す（ブラウザを動かす実装は 1 つ）。
- 埋め込みフォントのおかげで **CJK デッキでも文字化けしない**。フォントは配布版（アプリ同梱・`.mcpb`）では
  `cli.cjs`／`host.cjs` の隣の `fonts/`、リポジトリから起動したときは `public/fonts` を使う（#904。別の場所の
  フォントを使うときは環境変数 `SLIDECRAFT_FONT_DIR`）。返りは image content（PNG base64）＝tool-only
  （バイナリ resource はクライアント互換が薄いため `deck://` ミラーは持たない・ADR-0008）。

---

## データの送信（egress）について

- `alledito serve` 自身はクラウドにも LLM にも送信しない。
- ただし**エージェントに接続した時点で、deck の内容はそのエージェントのモデルに渡る**。
  これは「接続する」という選択そのものが opt-in の egress。機密スライドを扱う場合は、
  どのエージェント（ローカル/クラウド）に繋ぐかで判断する。
- GUI 側の AI Assist には別途「ローカルモデル限定モード」があり、そちらは GUI→LLM の
  送信を統治する（MCP 経路とは別の境界）。

---

## 呼出ログ（計測・既定 OFF・#512）

ツール呼出 1 回を JSON Lines 1 行で**ローカルファイルに追記**するだけの監査ログ（外部送信なし）。
ADR-0037 の指標（time-to-first-visual・往復数・増分性）と、ツール削除の証拠（呼出率）を集めるために使う。
有効にしない限りファイルは作られず、ツールの応答も変わらない。

- 有効化: solo は `alledito serve --metrics ./mcp-calls.jsonl`。協働ホスト（GUI の sidecar）は環境変数
  `SLIDECRAFT_MCP_METRICS=<path>` を設定して起動する。forward モード（GUI 稼働中の stdio）では `--metrics` は
  無視され、ホスト側のログに残る。
- 1 行の中身: `ts`・`tool`・`profile`・`doc`（docId）・`ms`・`outcome`（ok / reject / error）・reject の `code`・
  入出力の文字数（`inChars`/`outChars`）・mutation なら `mut`/`changed`/`changedN`/`wholeDeck`。
  `set_slide_markdown` は編集経路 `route`（`markdown`／`fallback`／`field-ops`／`rejected`〔系統混在・#764、形式の不正・#776 で拒否〕等）と効かなかった op の数 `skipped` も載せる（#631）。
  `route` は経路を決めた時点で記録するので、その後に拒否された呼出（例: 不正な ` ```diagram ` を含む Markdown）は
  `outcome:"reject"` でも `route:"markdown"` を持つ（route は「どの経路で処理しようとしたか」を表す・#714）。
  **deck 本文・Markdown・base64・エラーメッセージは載せない。**
- 集計: `npm run mcp:metrics -- ./mcp-calls.jsonl [--window-min 30] [--profile solo,collab-ai] [--json]`。
  ツール別呼出率・時間窓ごとの往復数と time-to-first-visual・deck 丸ごと再生成の比率・削除候補の証拠比率
  （[design/mcp-value-realign.md](design/mcp-value-realign.md) §7.4）を Markdown で出す。
- 単位はセッションではなく **docId × 時間窓**（ADR-0038・無呼出が `--window-min` 分続いたら次の窓）。
  トークンはサーバから見えないため、呼出数と文字数で代理する。

---

## v1 の制限（今後の拡張）

- scoped fs（`--root`）は入出力とも実装済み（ADR-0035 段階1＝出力・PR #304/#305、段階3＝入力・#306）。
  `--root/templates/` の template discovery（#332・ADR-0036）も実装済み。MCP `roots`（クライアント
  advertise・`--root` の代替 scope 源）は follow-up。loopback binary 配信（②）は **不採用**（ADR-0035 addendum）。
- `register_templates` の AI ロール公開（GUI マスターレジストリを AI からも編集）は **不採用/優先度低**：
  `--root/templates/` discovery（#332）で「自分のテンプレを AI に選ばせる」体験は GUI 一貫性を崩さず得られる。
- `generate_from_plan`（DeckPlan からの新規生成）は **作らない方針**（監査結論）。DeckPlan は
  エージェントが既に書ける内容で、Markdown にして `new_project` に渡せば同じ整形パス
  （parseMd→distillDeck）を通り、しかも `autoSelectLayout` で**任意テンプレに解決される**。
  別コードパス（`slidePlanToSlide` はレイアウト名ハードコードで alien テンプレに弱い）を
  増やす redundant を避ける。構造化入力が要るなら `new_project` の任意フォーマットとして畳む。
- 読み取りツールと `deck://` リソースは意図的な二重提供（上記「リソース」節参照）。削らない。
