# ADR-0045: MCP 新版（2026-07-28）を受ける配線 — 承認は「接続」から「申し込みハンドル」へ・入口は両時代受け・GUI の通知はリソース購読

- Status: Accepted（2026-12-21・ADR-0038 の範囲内の実装判断として決定〔ADR-0041 の委任〕。マージはオーナー承認）
- Date: 2026-12-21
- 一部 Superseded（2026-12-26）: D1 の「同じ client ID の新しい申し込みで古い `attachId` を消す」と、D2 の「省略時の
  既定の文書」は、[ADR-0047](0047-multiple-ai-sessions.md) の段階 1 で変わった（古い申し込みは残す・資料が 2 つ以上なら省略を断る）。
  段階 2 で、AI は常に `docId`（資料ごとの許可の番号）を渡す形になった。

## Context

[ADR-0038](0038-mcp-stateless-realign.md) は MCP 仕様 2026-07-28 版（以下「新版」。`initialize` とセッションを廃止し、
版とクライアント情報を各リクエストの `_meta` に載せる版）への追随の方向を決めた。SDK は v2 へ移った（PR #905）。
残りは新版を実際に受ける配線で、方向は決まっているが、ADR-0038 の後に入った [ADR-0040](0040-collab-always-on-and-client-approval.md)
（GUI でのクライアント承認）が**承認を接続（Streamable HTTP のセッション ID）に結び付けている**ため、そのままでは
セッションの無い新版で承認を判定できない。実測と SDK の確認結果は [docs/design/mcp-modern-wiring.md](../design/mcp-modern-wiring.md)。

確かめた前提（2026-12-21・SDK 2.6.0）:

- `serveStdio(factory, { transport })` は任意の transport を受け、プロセス内のメモリ上の線（`InMemoryTransport`）の上でも
  新版と 2025 系の両方を受ける。ツール一覧の変化通知（`sendToolListChanged()`）は、つないだ時代に合わせて
  新版では購読 ID 付き、2025 系では素の通知として出る。
- 2025 系のセッションを持つサーバは、新版の `_meta`（版・クライアント情報）付きのリクエストをそのまま受ける。
- `createMcpHandler` はリクエストごとにサーバを組み立てる。SlideCraft のサーバ（43 ツール）の組み立ては 1 回 約 1.2 ms。
- 新版でサーバから送れる通知は `subscriptions/listen` の 4 種（ツール・プロンプト・リソースの一覧変化と、リソースの更新）だけで、
  独自の通知（`notifications/slidecraft/*`）は送れない。

## Decision

### D1. 承認の鍵は「申し込みハンドル」

- アダプタ（`slidecraft-mcp`）は、ホストへ乗り換えるときに `POST /auth/apply` で申し込む。今 `initialize` に載せている
  ヘッダ（client ID・一度きりの claim・秘密の証明）と clientInfo をここで送り、ホストは不透明な `attachId` を返す。
- 以後の MCP リクエストはすべて `x-slidecraft-attach: <attachId>` を付ける。ホストの承認簿（`ApprovalBook`）は、
  これまでセッション ID を入れていた鍵に `attachId` を入れる。承認の判定・待ち・取り消し・秘密の受け渡しは変えない（R8: 判定は 1 か所）。
- 同じ client ID から新しい申し込みが来たら、古い `attachId` は消す（アダプタの終了はホストに届かないため、これで溜まらない）。
- `attachId` を持たない AI の新版リクエストは、承認が要る旨のエラーで断る（never-silent）。アダプタを通さず HTTP で
  直接つなぐ AI は、従来どおり 2025 系のセッションで受ける（下の D2）。

### D2. ホストの `/mcp` は両時代を振り分ける

- `isLegacyRequest` が真（`_meta` に版の宣言が無い）なら、今のセッション付きの経路で受ける（GUI・直接つなぐ AI・旧アダプタ）。
- 偽なら `createMcpHandler(factory, { legacy: "reject" })` で受ける。factory はリクエストごとに collab-ai の口のサーバを組み立て、
  承認は D1、`docId` 省略時の既定は ADR-0038 D1 の front doc（GUI が今見ている doc＝既存の選択共有 `FocusStore` の doc）。
- 受け付けるリクエスト本文の上限は今と同じ扱いにする（SDK 既定の 4 MiB では `.scft` の base64 が入らないことがある）。

### D3. 入口（`slidecraft-mcp`）は両時代を受け、転送は 1 リクエスト＝1 POST

- 単独（solo）のサーバは `serveStdio(factory, { transport: メモリ上の線 })` でつなぐ。正しい形の `server/discover`
  （版の宣言が `params._meta` にある）は SDK が答える。前置きのフィルタ（`discover-probe.ts`・#518）は残し、
  **解釈できない probe（最上位に `_meta` を置いた #518 の形）にだけ** -32601 を返す。v2 SDK の stdio もこの行を
  黙って捨てる（SDK 2.6.0 で実測・#908）ため、外すと #518 の無応答が戻る。
- ツール一覧の変化は、入口が自分で通知を組み立てず、単独のサーバの `sendToolListChanged()` で出す（時代の違いは SDK が吸収する）。
- クライアント情報は、2025 系は `initialize` から、新版は最初のリクエストの `_meta` から取る（取り出しは `initParamsOf` の 1 か所）。
- 転送中は、`server/discover` と `subscriptions/listen` は単独のサーバ（AI の時代に合わせた接続の持ち主）に残し、
  それ以外のリクエストを 1 件ずつホストの新版の口へ POST する。新版の AI のリクエストはそのまま、2025 系の AI のリクエストには
  覚えておいた版・クライアント情報の `_meta` を足す。2025 系の AI への応答からは新版だけの項目（`resultType`・`ttlMs`・
  `cacheScope`・`_meta` のサーバ情報）を除き、今と同じ形で返す。
- 退避口として、環境変数 `SLIDECRAFT_MCP_PROTOCOL=legacy` のときはフィルタがすべての `server/discover` に -32601 を返し、2025 系だけで受ける。

### D4. GUI の通知はリソース購読へ（GUI は自前のクライアントなので後から移す）

- GUI は ADR-0038 D3 の `/gui` の口（GUI 専用の token で守る・バスも別）へ新版でつなぐ。
- ホストの出来事は 3 つの固定リソースの更新通知（`notifications/resources/updated`）にする：deck の変更は
  `slidecraft://host/decks`、文書の開閉は `slidecraft://host/documents`、承認待ちの数と AI の動き出しは
  `slidecraft://host/approvals`。出来事の名前と中身（2025 系のセッションへ送るのと同じオブジェクト）は通知の `_meta` の
  `io.slidecraft/event`・`io.slidecraft/params` に載せる（`src/mcp/gui-events.ts` の 1 か所で組み立て・読み戻す）。
  当初案の文書ごとの `deck://{docId}` はやめた：SDK 2.6 の購読の絞り込みは URI の完全一致なので、文書が開くたびに
  GUI が購読を張り直すことになり、その間の変更を取りこぼす（#909 で確認）。これらは `/gui` のバスにだけ流す
  （AI の口から購読しても届かない）。購読が切れたら GUI は張り直し、その間の変化を読み直す。
- GUI が移り終えたら、セッション付きの経路は 2025 系で直接つなぐ AI のためだけに残る。2025 系の打ち切りは
  ADR-0038 D5 のとおり、Claude 製品側の期日が出てから別 ADR で決める。

## Consequences

- AI アプリ側の設定は変わらない（ADR-0038 D5）。新版を話すクライアントは新版で、そうでないクライアントは今のままで動く。
- ADR-0040 の承認の意味（誰を・いつ・どう取り消すか）は変わらない。鍵がセッション ID から `attachId` に変わるだけで、
  2025 系の経路ではこれまでどおりセッション ID が鍵になる。両経路の承認の振る舞いは同じテスト表で確かめる（R8）。
- `select_document` は新版の collab-ai の口には出さない（ADR-0038 D1）。入口が転送する AI は 2025 系でも新版の口を通るので、
  転送中は `select_document` が出ない（`docId` 省略時は front doc）。GUI に直接 2025 系でつなぐ AI の経路では残し、#512 の計測で
  使われていないと分かってから外す（ADR-0037「消すのは証拠が出てから」）。
- 入口が新版を名乗ると、Claude Code は新版でつなぐ。実機での振る舞いはリリース時の実機確認（ADR-0041 D3）で見る。
  問題が出たら D3 の退避口で戻せる。
- 実装は 3 段（ホストの新版の口 → 入口 → GUI）。各段は単独でマージでき、前の段だけでも何も壊れない。

## References

- [ADR-0038](0038-mcp-stateless-realign.md)・[ADR-0040](0040-collab-always-on-and-client-approval.md)・[ADR-0033](0033-mcp-single-control-plane.md)・[ADR-0037](0037-mcp-surface-realignment.md)
- [docs/design/mcp-modern-wiring.md](../design/mcp-modern-wiring.md)（確かめた前提・段ごとの作業・受け入れ基準）
- SDK: [Supporting protocol revision 2026-07-28](https://ts.sdk.modelcontextprotocol.io/v2/migration/support-2026-07-28)
- #514・PR #905・段 4a #907・段 4b #908・段 4c #909
