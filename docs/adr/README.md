# Architecture Decision Records (ADR)

Alledito（v0.6.0 までの名前は SlideCraft）の **決定済み＆実装済み**アーキテクチャ決定の記録。各 ADR は `Context / Decision / Consequences / References`。

- 新しい決定は番号を増やして追加する。ADR は原則 **immutable**（覆す場合は新 ADR で supersede し、古い方の Status を `Superseded` にする）。
- 前方向きの計画は [../ROADMAP.md](../ROADMAP.md)、詳細設計は [../design/](../design/)、MCP の使い方は [../mcp-server.md](../mcp-server.md)。

| # | 決定 | Status |
|---|------|--------|
| [0001](0001-product-form-desktop.md) | プロダクト形態＝Tauri デスクトップアプリ（browser=dev・dual-mode IPC） | Accepted |
| [0002](0002-primary-surface-deck.md) | 主面＝視覚 deck（deck=唯一の源・Markdown は入出力のみ） | Accepted |
| [0003](0003-diagram-pipeline.md) | 図パイプライン＝DiagramSpec 正典＋共有 painter（WYSIWYG・native・画像ゼロ） | Accepted |
| [0004](0004-ooxml-style-hierarchy.md) | OOXML スタイル階層＝lstStyle は差分のみ | Accepted |
| [0005](0005-harness-over-model.md) | harness-over-model ＋ 自動修復ループ（distill/refine） | Accepted |
| [0006](0006-ai-integration-architecture.md) | AI 統合＝Core+Adapters・headless MCP 先行・OS ユーザ=信頼 | Accepted |
| [0007](0007-mcp-server-design.md) | MCP サーバ設計（決定論レバー・native-only export・--no-fs） | Accepted（stdio 単一管制は [0033](0033-mcp-single-control-plane.md) で部分 supersede・`--no-fs のみ`は [0035](0035-mcp-bulk-data-exchange.md) で部分 supersede・他は存続） |
| [0008](0008-mcp-tool-surface.md) | MCP ツール/リソース面（監査結論：reads は二重提供・generate_from_plan=作らない） | Accepted |
| [0009](0009-p2-collab-host.md) | P2 協働ホストモデル（sidecar=真実・multi-doc・server-undo・双方向・配布） | Accepted |
| [0010](0010-security-model.md) | セキュリティモデル（token=境界・loopback・no-fs/scoped・zip 硬化） | Accepted |
| [0011](0011-placeholder-input-bijection.md) | プレースホルダ⇄入力＝検証済み全単射（役割バインドはレンダー1境界に封じる） | Accepted |
| [0012](0012-ai-edit-structure-preservation.md) | AI 編集の構造保全ハーネス（reconcile+validate を全経路・正準規約は単一の源） | Accepted |
| [0013](0013-svg-native-text.md) | 図テキストを SVG `<text>` に統一（foreignObject 廃止・印刷/canvas 堅牢化・shrink=PPTX fit 準拠） | Accepted |
| [0014](0014-template-authoring.md) | テンプレ作成補助（修復オファー・ゼロから生成・AI はスペック提案のみ・レジストリ永続化） | Accepted |
| [0015](0015-mcp-brushup.md) | MCP ブラッシュアップ（**手前半優先**：オーサリング契約露出＋テンプレ discovery／統一 mutation envelope・構造操作 4 tool・`get_slide`） | Accepted（実装 S1–S6） |
| [0016](0016-security-review-theme4.md) | セキュリティレビュー テーマ4（5 サーフェス全面監査・ADR-0010 補追：既定 egress を絞り custom は opt-in・svgCache 不信＋エクスポート CSP） | Accepted（監査完了・是正はバックログ） |
| [0017](0017-inapp-offline-ai-runtime.md) | 内蔵オフライン AI ランタイム＋環境適応モデルティア（同梱 llamafile sidecar・RAM/cores で phi-3.5⇄granite-4.1-8b・pinned GGUF auto-DL・env-free 配布） | Accepted（Windows/Linux 実機検証・mac 署名は CI 待ち） |
| [0018](0018-validation-at-adoption-gate.md) | AI 編集の検証は採用ゲートに（描画は止めない・ADR-0012 補追：`reconcileSlideEdit` が採用前に reconciled 結果＋warnings を提示・採用済みは常に描画） | Accepted |
| [0019](0019-partial-edit-ops.md) | AI 単一スライド編集は「構造化編集 ops → 決定論マージ」（部分生成・変更フィールドのみ出力し drift を源で断つ・弱モデルは全文フォールバック温存・自己修復リトライ＋best-of-N を段階実装） | Accepted |
| [0020](0020-image-embedding.md) | 画像埋め込みは data URI 埋め込み（Markdown `![alt](src)` → SlideIR image ブロック・PPTX は media 抽出＋`<p:pic>`・ペースト/D&D で挿入） | Accepted |
| [0021](0021-auto-update-strategy.md) | 自動更新の初回戦略＝軽量通知・完全署名 Updater は保留（v0.1.0 は macOS=brew upgrade／Windows・Linux=手動再DL・署名鍵の回転不能性を初回で背負わない） | Accepted（2026-07-07） |
| [0022](0022-bundle-mcp-cli.md) | MCP CLI をアプリに同梱（ビルド不要のエージェント駆動・`build:mcp:bundled` で全依存内包バンドル＋macOS PATH ランチャ・v0.2.0 以降で有効） | Accepted（bundle 内容を [0033](0033-mcp-single-control-plane.md) で更新＝host サーバ＋stdio アダプタ） |
| [0023](0023-third-party-master-idx-convention.md) | 素の第三者マスターでの idx-META 規約の適用可否（自前規約に従うマスターだけに idx-META 分岐をゲート・`usesMetaIdxConvention` が構造シグナルで判定・CX Sample 等の本文誤分類を解消） | Accepted |
| [0024](0024-scft-file-association.md) | `.scft` 拡張子への短縮とアプリ関連付け（ダブルクリックで開く・OS 起動パスは Rust が fs スコープ許可の上で queue→webview が drain・single-instance で二重起動を防止） | Accepted |
| [0025](0025-placeholder-role-resolution.md) | Placeholder のロール解決＝明示ラダー＋gate 付き title リカバリ（type/idx-meta/body が絶対な上で、layout に title が皆無の時だけ name＋idx0/geometry の合議で title 昇格・健全テンプレは byte-identical） | Accepted |
| [0026](0026-ai-remake.md) | AI 非決定 Re-make（第3の取り込み口・構造マッピング＝AI は分類器のみで各レイアウトを canonical へ写像し幾何/装飾は canonical 側から取る・never-worse で決定論 Re-make にフォールバック） | Superseded by [ADR-0028](0028-retire-ai-remake-option-c.md)（option C は撤去。理由は ADR-0028 参照） |
| [0027](0027-remake-source-visual-preservation.md) | Re-make v2＝ソース視覚層の保持＋幾何ベース Placeholder 識別（装飾・背景・幾何はソースを保持しフォントのみ正規化・幾何ベースのロール識別を土台に強化・ADR-0026 の canonical 写像部分を部分 supersede） | Accepted |
| [0028](0028-retire-ai-remake-option-c.md) | AI Re-make（option C）の撤去（faithful Re-make と決定論 Re-make で用途を満たすため導線ごと削除・AI の再登場は parse-audit で決定論の失敗が実証された時のデータ駆動） | Accepted |
| [0029](0029-cover-subtitle-role-recovery.md) | 表紙 subtitle の gated リカバリ（ADR-0025 の subtitle 版・rung は idx 規約のみ＝幾何は ADR-0023 の第三者マスタ契約を壊すため不採用） | Accepted |
| [0030](0030-binding-plan-single-authority.md) | BindingPlan＝束縛の単一 authority（`resolveBinding`/`slideBindingPlan` で観測合成・段階的 A–E・段階A は byte-identical＋診断のみ増える＝#97/#135/#128 の silent-drop を surface） | Accepted（段階A–B 実装済） |
| [0031](0031-maintainability-gates.md) | 保守性ゲート＝構造規約の実行可能化（G1: 権威/R1/R2/循環を arch-conformance テストで CI 必須化・ratchet 運用／G2: 意味の重複には一致テスト必須＝R8／G3: 傾向センサスは fail させない・複雑度ゲートやカバレッジ%目標は不採用） | Accepted |
| [0032](0032-authoring-notes-and-sections.md) | authoring 記法拡張＝`<!-- note -->` ノートマーカー＋`<!-- section -->` 章タグ（章扉は生成でなく著者スライド＝ADR-0002/0030 との衝突回避・目次は `<!-- toc -->` 導出専用で複製状態を持たない=R8・新記法なし md は byte-identical） | Accepted（「便利スライドの生成は行わない」方針は [0034](0034-convenience-slide-generation.md) で部分 supersede・live 導出/ノート/章タグは存続） |
| [0033](0033-mcp-single-control-plane.md) | MCP の単一管制（口=薄い transport アダプタは複数可・管制=deck 権威/`commitMutation`/undo/doc lifecycle は単一）。stdio 専用管制（単独 Session 経路）を廃止し host の管制に合流・非対称解消（D1）／client 側も 1エンドポイント adaptive front へ（D2・後続）／北極星＝GUI `ai-apply` も同一管制へ | Accepted（D1 実装予定・D2 計画。D2 の「起動時に 1 回だけ探す」は [0040](0040-collab-always-on-and-client-approval.md) で部分 supersede） |
| [0034](0034-convenience-slide-generation.md) | 便利スライドの生成＝live/static ハイブリッド（GUI 生成メニュー・各タイプで live＝drift-proof 導出／static＝編集可能な普通スライドを選択・目次は live 既定）。ADR-0032 D2 の「生成却下」をモード選択で解消・特殊記法は手書き必須でなくなる | Accepted（目次から実装・他タイプ後続） |
| [0035](0035-mcp-bulk-data-exchange.md) | MCP バルクデータ授受＝バイトを JSON-RPC に載せず参照渡し。data plane は **fs（`--root`・入出力とも scoped dir に封じる）→ base64**（②loopback binary は不採用＝forward AI が token を持てず届かない・fs/projection で充足）。ADR-0007 の「--no-fs のみ」を部分 supersede | Accepted（①出力 #304・③入力 #306 実装済み・②不採用） |
| [0036](0036-scope-template-discovery.md) | `--root/templates/` テンプレ discovery（stdio 単体の list_templates が scope 配下の規約ディレクトリをスキャンし builtin に合流・GUI レジストリとは独立経路・register_templates 非公開は不変） | Accepted（2026-07-23） |
| [0037](0037-mcp-surface-realignment.md) | MCP サーフェス再設計の原理＝用途の主従（U1 ライブ共著が主・U3 テンプレ工務は維持）×ループ温度（コールドは bootstrap 統合可・ホットは最小直交死守・人間側はプロファイル別登録）。拡張はまず md-DSL・削除は最後に証拠つき・ADR-0008 フロアは存続 | Accepted（実装は #406 子タスク） |
| [0038](0038-mcp-stateless-realign.md) | MCP の stateless 化（仕様 2026-07-28）への追随＝文書ハンドル（`docId` 唯一の状態キー・既定は front doc）／変更通知はリソース購読（`subscriptions/listen`）／口＝プロファイル（stdio・`/mcp`・`/gui`）／relay は管制を持たない薄い枠組みアダプタ。同一コマンドで両時代受け＝AI アプリ側の設定変更ゼロ。ADR-0009/0033 を補完 | Accepted（2026-11-06・実装は #514 子タスク） |
| [0039](0039-ux-gates.md) | UX ゲート（ADR-0031 の G4）＝「UX が良い」の定義は ISO 9241-11・原則は ISO 9241-110 の 7 原則に Nielsen／Shneiderman／Norman を対応づけた 1 枚が正本・法則から導いた UX 予算を `tests/ux-budget` の ratchet で守る（数値はテストが正本）・GUI の PR はヒューリスティック評価（重大度 3 以上はマージ阻害）・節目に UMUX-Lite | Accepted（2026-11-08・方向性はユーザ合意） |
| [0040](0040-collab-always-on-and-client-approval.md) | 協働ホストの常時起動・単独サーバの再探索・クライアント承認（GUI 起動でホストも起動し、編集ロックは許可済み AI の最初の呼び出しから／単独のアダプタは呼び出しごとに `host.json` を確かめ、deck が無ければ転送へ乗り換え・deck があれば閉じるよう告げる／初めて見るクライアントは GUI で許可・既定は拒否・クライアント別の秘密を keychain に保存し取り消せる）。ADR-0033 D2 を部分 supersede・ADR-0009／0010／0038 を補う | Accepted（2026-11-23・ユーザ合意） |
| [0041](0041-decision-criteria-and-delegation.md) | 判断基準とオーナー委任の範囲（D1 目的＝AI と組んで会社テンプレに沿った資料を短時間で作る個人／D2 アニメーション等はやらず出口を優先／D3 月 1 リリース目安・テスト期待値の更新は理由つき事後報告・実機確認は 30 分の最小セット／D4 署名鍵・外部審査・新依存は保守と撤退手段があれば採る／D5 見た目は 3 案から選択・無返答は第 1 案）。範囲内は Claude が決めて事後報告、main マージ・新依存の最終承認・鍵の保管・外部公開はオーナー確認 | Accepted（2026-12-19・オーナー合意） |
| [0042](0042-ai-app-first-collaboration.md) | AI 連携の主役を利用者の AI アプリに移す（会話は AI アプリ・配置と検査と採否は SlideCraft／✨ AI は入口 1 つ〔つなぐ前は右から出る窓・つないだ後は右の列・2026-12-25 改訂〕・アプリ内 AI は「AI アプリなしで使う」に畳む／選択の共有・依頼メモ・定型の依頼〔MCP プロンプト〕を足す／AI の変更は一覧で 1 件ずつ戻せる／MCP Apps は SDK v2 の後）。ADR-0005 は不変、0006／0017／0033／0040 を補う | Accepted（2026-12-19・オーナー合意・実装は段階的） |
| [0043](0043-visual-check-cost.md) | AI の見た目確認のコストを下げる＝安い順（文字の診断 → 変わったスライドだけの画像 → 読める最小の大きさの 1 枚）に必要な所だけ見る。段 1 は `get_deck_image({onlyChanged:true})`（描画マークアップのハッシュで厳密に判定・30 枚で 1 枚直した後の再確認は 3,588 → 126 トークン）。段 2（1 枚 960×540）と、モデル上限内のシートも実装。案 D（使う文字だけのフォントと、ブラウザの短時間の使い回し）で 2 枚目から約 0.07 秒、画素差分と OCR は不採用 | Proposed（2026-12-19・段 1、段 2、案 C、案 D を実装） |
| [0044](0044-layout-block-and-body-arrange.md) | 表現力の拡張（本文枠の中に書く ```layout ブロック＝HTML/CSS の安全な部分集合を自前の小さな solver で決定論配置し、ネイティブの図形・文字・lucide アイコンで描く・色と書体はテーマの値だけ／本文と図・表の並べ方 side・stack・fill を 1 枠の中で分ける／画像・表・図に赤丸・赤枠の強調を重ねる・強調色だけテーマ外） | Accepted（2026-12-19・オーナー承認・試作 #849・本実装 #854〜#858） |
| [0045](0045-mcp-modern-era-wiring.md) | MCP 新版（2026-07-28）を受ける配線（承認の鍵をセッション ID から申し込みハンドル `attachId` へ・ホストの `/mcp` は `isLegacyRequest` で両時代を振り分け・入口は `serveStdio` をメモリ上の線で使い両時代受け／転送は 1 リクエスト＝1 POST・GUI の通知は `/gui` の口でリソース購読へ）。ADR-0038 を具体化し ADR-0040 の承認の意味は不変 | Accepted（2026-12-21・委任範囲内・実装は #907・#908・#909） |
| [0046](0046-table-merged-cells.md) | 表のセル結合の書き方（結合される側のセルに `<<`＝左・`^^`＝上。記号は表の行データに文字のまま残しスキーマは変えない・PPTX はネイティブの結合セル・見出しのセルを下につなぐと 2 段見出し・四角形にならない指定は文字のまま描いて診断で知らせる） | Accepted（2026-12-23・ADR-0041 の委任範囲内） |
| [0047](0047-multiple-ai-sessions.md) | 複数の AI の同時作業と、資料ごとの許可（同じアプリの接続を並べて持つ・資料ごとに許可し、許可 1 件につき MCP の state handle を 1 つ渡す・利用者から先に「AI に共有」できる・判定は 1 か所・他者が変えたスライドへの古い書き込みと他者の変更の undo を断る・共有は資料ごとに終える・サーバ化に備えて相手の形に利用者を入れる）。合意後に ADR-0038 D1・ADR-0040 D1／D3-4・ADR-0045 D1／D2 を部分的に supersede | 一部 Accepted（2026-12-26・基本線と段階 1） |
| [0048](0048-in-app-updater.md) | アプリ内の更新ボタン（Tauri 公式の署名付き更新を Rust 側だけに足す・対象は Windows の .exe／.msi と Linux の AppImage・Mac は brew のまま・使用中の `node.exe` は名前を変えてから写す・署名は 1 ジョブでまとめて行い鍵はオーナーが保管）。再開して採択したら ADR-0021 の「保留」を置き換える | Proposed・見送り（2026-12-26・オーナーが本番の鍵を今は持たないと決めた。ADR-0021 が引き続き有効） |
| [0049](0049-chart-settings.md) | グラフの種類の足し方（`xychart` に `style`・`horizontal`・`labels`・`totals`・`highlight` を省略可能な項目として足す。ドーナツは `pie` の項目、`type` を増やすのはデータの形が違う `scatter` だけ。PowerPoint のグラフに無い合計と増減の表示は、塗りの無い系列で作る。Excel 2016 以降のウォーターフォール専用グラフは使わない） | Accepted（2026-12-28・オーナー承認） |
| [0050](0050-table-alignment-and-highlights.md) | 表の列の揃えと強調（区切り行の `:-:` を効かせる・表のすぐ下の `<!-- highlight: col=3 -->` で列／行／セルをテーマの薄い色で塗り、列と行は線で囲む・表の型に省略できる `align` / `highlights` を足す・効かない指定は診断で知らせる） | Accepted（2026-12-28・型の変更はオーナー承認） |
| [0051](0051-ai-context-budget.md) | AI に渡す量を、テンプレートや資料の大きさに比例させない（一覧は 1 件 1 行か件数の上限・詳しい中身は 1 件ずつ・編集の返事は AI がまだ知らないことだけ・省いた分は件数で必ず知らせる・GUI の接続は完全な応答のまま・上限をテストで守る） | Accepted（2026-12-28・段 1 を実装） |
| [0052](0052-table-values.md) | 数字が見える表（強調の行に `scale`〔濃淡〕／`bar`〔行の中の棒〕を足す・`◔◑◕` を含む表の円の文字を図形で描く・塗りはセルの書式、棒と円は表の上の図形・`TableHighlight` に省略できる `style` を足す） | Accepted（2026-12-28・型の変更はオーナー承認） |
| [0053](0053-no-automatic-slide-split.md) | スライドを自動では分けない（原稿の 1 枚は資料の 1 枚・収まらない本文は警告・分割は AI が `split_overflowing_slides` を呼んだときだけ） | Accepted |
| [0054](0054-issues-told-once.md) | 課題は、見える害があるものだけを警告にし、AI には 1 度だけ伝える（あふれは描いた位置で測る・編集の返事は増えた課題と読んでいない課題だけ・残っているものは `still` に番号・全部は `get_deck_issues`） | Accepted（2026-12-28） |
| [0055](0055-rename-to-alledito.md) | 製品名を SlideCraft から Alledito に変える（見える名前だけを変え、保存先・設定・ファイル形式・通信の識別子は変えない・0.6.0 への上書きで置き換わる・`slidecraft-mcp` も動く・リポジトリ名はそのまま） | Accepted（2026-12-29・オーナー承認） |
| [0056](0056-column-widths.md) | 列の幅（書いていなければ等幅を基本に中身に合わせて自動・`<!-- col width=40% -->` で指定・`SlideIR` に省略できる `columnWidths` を足す・動かせないレイアウトでは等幅のまま warn） | Accepted（2027-01-02・記法と型の変更はオーナー承認） |
