# MCP 新版（2026-07-28）を受ける配線 — 実装設計（#514 段 3 後半・段 4）

- Status: 設計確定 → 決定部分は [ADR-0045](../adr/0045-mcp-modern-era-wiring.md)
- Date: 2026-12-21
- 前提: [ADR-0038](../adr/0038-mcp-stateless-realign.md)（方向）・[mcp-stateless-realign.md](mcp-stateless-realign.md)（診断）・PR #905（SDK v2 へ移行済み）

この文書の「新版」は MCP 仕様 2026-07-28 版（`initialize` とセッションが無く、版とクライアント情報を各リクエストの
`_meta` に載せる版）、「2025 系」はそれより前の版（2025-06-18 / 2025-11-25）を指す。

## 1. 今の配線と、新版で困る所

```
AI アプリ ─stdio─ 入口（cli.ts / adaptive-front.ts）─┬─ メモリ上の線 ─ 単独サーバ（solo）
                    └ discover-probe.ts（-32601）  └─ HTTP（セッション）─ 協働ホスト（host.ts）─ GUI（collab-client.ts）
```

| 所 | 今の作り | 新版で困ること |
| --- | --- | --- |
| 入口の単独サーバ | `server.connect(メモリ上の線)` | この形は 2025 系しか話さない（SDK の仕様） |
| 入口の前置き | `server/discover` に必ず -32601 | 新版を名乗れない（意図どおりの暫定） |
| 乗り換え時の通知 | 入口が `notifications/tools/list_changed` を自分で組み立てる | 新版では購読 ID の無い通知は届かない |
| 乗り換え（attach） | AI の `initialize` を覚えておき、ホストへ自分の `initialize` を送り直す。承認の申し込みもこれに載せる | 新版の AI は `initialize` を送らない |
| ホストの承認 | 承認簿の鍵＝セッション ID（ADR-0040） | 新版にセッションが無い |
| ホストの「今の doc」 | 接続ごとの active doc（`select_document`） | 接続ごとの状態を持てない（ADR-0038 D1） |
| GUI への通知 | 独自通知 `notifications/slidecraft/*` を各セッションへ送る | 新版で送れる通知は購読の 4 種だけ |

## 2. 確かめた前提（2026-12-21・SDK 2.6.0・確認済み）

1. `serveStdio(factory, { transport })` はメモリ上の線でも両時代を受ける。`server/discover` → `subscriptions/listen` →
   `tools/call` も、`initialize` → `tools/call` も通った。
2. つないだサーバの `sendToolListChanged()` は、新版では `notifications/tools/list_changed` に購読 ID
   （`_meta["io.modelcontextprotocol/subscriptionId"]`）を付けて出し、2025 系では素で出す。入口が時代を見分ける必要は無い。
3. 2025 系でつないだサーバに新版の `_meta`（版・クライアント情報・能力）付きのリクエストを送っても、そのまま答える。
4. 新版の結果には `resultType` が、一覧系には `ttlMs`・`cacheScope` が必須（core のスキーマ）。
5. `createMcpHandler` の factory はリクエストごとに呼ばれ、`requestInfo`（元の HTTP リクエスト）を受け取れる。
   本文の上限は既定 4 MiB（`maxRequestBodySize`）。
6. `buildServer`（43 ツール・リソース・プロンプト）の組み立ては平均 1.2 ms（200 回の平均）。リクエストごとに組み立ててよい
   （ADR-0038 の「ツール表を 1 回構築」の心配は不要）。
7. 新版でサーバから送れる通知は、`subscriptions/listen` の 4 種（ツール・プロンプト・リソースの一覧変化と、リソースの更新）。
   リソースの更新には任意の `params`（`_meta` を含む）を載せられる。

## 3. 目指す配線

```
AI アプリ ─stdio─ 入口 ─┬─ serveStdio(factory, メモリ上の線) ─ 単独サーバ（両時代）
                         └─ 1 リクエスト＝1 POST（x-slidecraft-attach）─┐
                                                                         ▼
                             協働ホスト /mcp ─┬─ isLegacyRequest → セッション付き（2025 系・直接つなぐ AI）
                                              └─ createMcpHandler（新版・collab-ai）
                             協働ホスト /gui ── createMcpHandler（新版・collab-gui・GUI 専用バス）─ GUI
                             協働ホスト /auth/apply・/auth/nonce・/auth/claim（申し込みと秘密の受け渡し）
```

決定の理由は ADR-0045。要点は、承認の鍵をセッション ID から「申し込みハンドル」（`attachId`）に替えるだけで、
ADR-0040 の承認の意味は変えないこと。

## 4. 段と受け入れ基準

各段は単独でマージでき、前の段だけでも何も壊れない。テストは先に書く（R3）。

### 段 4a: ホストの新版の口（AI 用）— #907

- `POST /auth/apply`: 本文 `{ clientInfo }`、ヘッダは今の `initialize` と同じ（`x-slidecraft-client-id`・`-claim`・`-nonce`・`-proof`）。
  `applicationOf` と `book.apply(attachId, info, via)` をそのまま使い、`{ attachId }` を返す。同じ client ID の古い `attachId` は `book.forget`（**#1008 で変更**: 並べて持つ。[ADR-0047](../adr/0047-multiple-ai-sessions.md) D1）。
- `/mcp` の POST を `isLegacyRequest` で振り分け、新版は `createMcpHandler(factory, { legacy: "reject", maxRequestBodySize })` へ。
  factory は `requestInfo` の `x-slidecraft-attach` から承認を引き、collab-ai の口を組み立てる。
- `docId` 省略時の既定（新版の口だけ）＝ front doc（`FocusStore` が持つ GUI の表示中の doc）。**#1009 で変更**: AI の呼び出しは front doc を既定にしない（[ADR-0047](../adr/0047-multiple-ai-sessions.md) D2）。GUI 自身の呼び出しだけに残る。`select_document` は新版の口に出さない。
- 受け入れ: 承認の場面表（未申し込み・待ち・許可・拒否・取り消し・証明失敗・秘密の受け渡し）を、2025 系の経路と新版の経路で
  **同じ表から**流すテスト（R8）。新版のクライアントは v2 の `Client` を `versionNegotiation: { pin: "2026-07-28" }` で
  `handler.fetch` に直結する。2025 系の既存テスト（host-*）は無変更で緑。

### 段 4b: 入口の両時代受け — #908

- 単独サーバを `serveStdio(factory, { transport })` でつなぐ。factory は同じ session・host context で `buildServer` を返し、
  最後に作ったインスタンスを覚える（乗り換え時の `sendToolListChanged()` 用）。
- `discover-probe.ts` は残す。既定は「解釈できない probe（最上位 `_meta`）だけに -32601」、退避口
  （`SLIDECRAFT_MCP_PROTOCOL=legacy`）では「すべての probe に -32601」。v2 SDK の stdio も最上位 `_meta` の行を黙って捨てる（実測）。
- 転送する AI は 2025 系でも新版の口（`collab-ai-modern`）を通るので、転送中は `select_document` が出ない。
- `initParamsOf` を「`initialize` の params か、最初のリクエストの `_meta`」から取るようにする。
- 乗り換え（`host-attach.ts`）は `initialize` の送り直しをやめ、`/auth/apply` で `attachId` を得る。転送は 1 リクエストを
  1 回の POST にし、応答（JSON か SSE）の各メッセージを AI へ返す。2025 系の AI へは新版だけの項目を除く（ADR-0045 D3）。
- 受け入れ: `adaptive-front.test.ts` の全場面を 2025 系と新版の AI で流す（同じ表）。組み上がった `cli.cjs` で
  新版（`server/discover` → `tools/list` → `tools/call`）と 2025 系の両方が通る（`mcp-cli-bundle.test.ts`）。
  2025 系の AI に返る bytes は今と同じ（単独・転送とも）。`--doctor` は新版でも話しかけて結果を出す。

### 段 4c: GUI を新版へ — #909

- `/gui` の口（GUI token で守る・バスは別）。`collab-client.ts` は新版に固定してつなぎ、`subscriptions/listen` で購読する。
- 通知の対応: `deckChanged` → `deck://{docId}` の更新（`_meta` の `io.slidecraft/rev`・`opId`・`origin`・`changedIndices`・
  `templateChanged`・`templateName`）。`documentOpened`/`documentClosed` → `slidecraft://host/documents` の更新
  （`_meta` に開閉と docId・題名・枚数）。`clientApprovalsChanged`/`aiActive` → `slidecraft://host/approvals` の更新。
- GUI のタブ切替を front doc として伝える（既存の選択共有の報告を使う）。
- 受け入れ: `collab-client` の既存テスト（イベントの中身）を新版の経路で同じ期待値のまま通す。e2e は無変更で緑。

### 段 4d（この設計の外）

2025 系の打ち切りと、セッション付き経路の削除。ADR-0038 D5 のとおり Claude 製品側の期日が出てから別 ADR で決める。

## 5. 不変条件

- AI アプリ側の設定は変えない（ADR-0038 D5）。2025 系のクライアントは移行中ずっと今のまま動く。
- 管制は 1 つ（ADR-0033）。入口は deck の状態・取り消し履歴・doc の開閉を持たない。
- ツール名・入出力は変えない。口ごとの一覧の違い（`select_document` を新版の collab-ai に出さない）は ADR-0038 D1 による。
- 承認の意味（ADR-0040）は変えない。両経路で同じ場面表を通す。
- 同梱物は上限（13,600,000 B）以内。`serveStdio`・`createMcpHandler` は server パッケージに既に入っているので大きくは増えない見込み（推測・各段で測る）。

## 6. 未確認・リスク

- Claude Code・Claude Desktop が新版の stdio サーバとどう話すか（`subscriptions/listen` を開くか、一覧のキャッシュを使うか）は
  未確認。段 4b の後の実機確認で見る。問題が出たら退避口で 2025 系に戻せる。
- 転送中に新版の AI が開いた `subscriptions/listen` は単独サーバに残るので、ホスト側の変化（deck の更新）は AI に届かない。
  今も AI は deck の通知を使っていない（追随は GUI の機能・ADR-0038 D2）ので縮退ではない。
- （#909 で解消）2025 系の経路（直接つなぐ AI）と新版の経路で、`docId` 省略時の既定が段 4a〜4c の間だけ違う（前者は接続ごとの active doc、
  後者は front doc）。段 4c で 2025 系の経路の既定も front doc に揃え、意味を 1 つにする（R8）。2025 系の経路に残す
  `select_document` は、その接続が `docId` を省いたときの既定を上書きするだけにする（GUI の表示は動かさない）。
