# SlideCraft ロードマップ

前向きの**テーマ**のみを記す。個別の作業項目（bug / task / 残作業）は
**[GitHub Issues](https://github.com/zyuuryuu/slidecraft/issues)** で追跡する（このファイルには溜めない —
CLAUDE.md「課題・記録の置き場」参照）。実装済みの履歴は [shipped.md](shipped.md)、決定は
[docs/adr/](adr/)、設計仕様は [docs/design/](design/)。

**現在地（2026-12-18）**：**v0.6.0 タグ直前**（version:set 済み・タグ push と publish は RELEASING 手順 4 以降＝手動）。
目玉＝1 スライドに複数ビジュアル（#392）・プリセット テンプレ Pitch／Executive／Campaign（#595/#596/#598）・テンプレの強化と調整（#568/#570）・AI 編集の部分適用（#106）・協働ホストの常時起動とクライアント承認（ADR-0040）・上部バーの整理（ADR-0039）。macOS の動作要件は 12 以降（#800 B5）。詳細は
[shipped.md](shipped.md) / [CHANGELOG](../CHANGELOG.md)。

---

## テーマ（各作業は Issue で追跡）

| テーマ | 中身 | Issues |
| --- | --- | --- |
| **束縛の一元化（ADR-0030 D–E）** | 段階D（buildFieldMap）→ E（group 統合）— 着手時に起票（段階C 相当の診断 floor は #135 で完了） | — |
| **任意マスター取り込み理解** | 未束縛の UI surface・複数 master・野生コーパス収集・AI ラストマイル・表紙 subtitle（証拠待ち） | [`master-intake`](https://github.com/zyuuryuu/slidecraft/labels/master-intake)（#97 #99 #116 #128 #143） |
| **既定テンプレ品質** | 内蔵30オミット・Re-make dark ロゴ | #117 #118 |
| **表・描画 / HTML** | SmartArt/複雑図形のプレビュー追随（残スコープは会社テンプレ待ち・図ノード衝突/折返し #104 と slice 1–2 は完了・shipped.md 参照） | #105 |
| **AI 編集の深化** | 部分生成 ops（P2–P4）・encoding 事故の構造抑止 | #106 #107 |
| **GUI / アプリ堅牢性** | 最背面画像ドラッグ・Help 導線・.scft version ゲート | #122 #114 #121 |
| **リリース / 配布 / セキュリティ** | アプリアイコン・Win 署名・Intel mac・署名付き自動更新・egress hard boundary／**リリース工程の自動化・堅牢化**（tap ミラー自動化 #288・リリースノート ADR リンク絶対化 #289・タグ発火の摩擦 #290） | [`release`](https://github.com/zyuuryuu/slidecraft/labels/release)（#110–#112 #120・#288–#290）・#119 |
| **表現力の出口（2026-11-07 整理）** | ネイティブ chart の段 2（種類・記法の拡張＝`DiagramSpec` 変更・R4）→ 段 3（既定を native に）・スライド画像（PNG）書き出しの 1 操作化・表の結合セル・数式（画像化）の調査・アクセシビリティ規則（alt 欠落・コントラスト・読み順）— 段 1 は #554 で出荷。各項目は GO 時に起票 | #554（段 1 完了） |
| **保守性（ADR-0031 運用）** | 凍結/許可リストの ratchet 縮小（分割は #129 型・継続運用） | — |

---

## 既知の仕様（非バグ・再調査不要）

- **スコープの決定（2026-11-07・ユーザ裁定）**: 既存 .pptx の**内容**取り込み（テキスト・表・画像を Markdown に逆変換）は
  **やらない**（入口はテンプレ取り込みに集中）。トランジション／アニメーション／動画・音声は
  **やらない**（箇条書きの段階表示を含む・[ADR-0041](adr/0041-decision-criteria-and-delegation.md) D2・2026-12-19。旧「v0.6 / v0.7 で再議」を閉じた）。SlideCraft は「構造化入力 → 決定論レイアウト → 診断と画像で AI が見える」を芯とし、
  自由配置 WYSIWYG・本家の周辺機能は追わない。
- 表セル文字・図ノード文字は独立図形のため、スライドマスター body 書式には非追従（継承対象外）。
- **検証で棄却（2026-07-07）**：`get_deck_issues` 長い箇条書き過検知＝非バグ（検知は `SENTENCE_BULLET=28`、
  報告の `charsPerBullet:59` は別 budget）／空本文スライド未検出＝意図的仕様（title-only は正当）／
  大規模テンプレのロール推定ズレ＝偽（tbl/chart/pic は idx 分岐より先に尊重）。実在は
  [ADR-0023](adr/0023-third-party-master-idx-convention.md) 既知エッジ（規約 opt-in マスタの
  body@idx15/16 誤分類）のみで、素朴な typed-title ゲート修正は同梱テンプレを退行させるため不可。
- **矛盾センサスで実証（2026-07-19・#146）**：実コーパス（会社 .potx 7種＋CX）で type×幾何の矛盾 0
  ＝type メタデータは健全マスターで信頼できる。幾何の重み上げが効くのは velis 型の野生テンプレのみ
  → 層1の梯子→融合転換は #143（野生コーパス）で実例が溜まったら再計測して判断。

---

## 依存・運用（継続追跡）

- **dependabot**：滞留分は 2026-07-19 に全件処理 — #123 `serde_with`（security fix）・#92 `gitleaks-action`
  v3・#90 `tauri-action` v1（CI build で実走検証）・#93 `sysinfo` 0.39 をマージ、js-yaml v5（メジャー）は
  破壊的変更（default export 廃止・空入力 throw）の移行込みで PR #204 として処理（`engine/yaml-io.ts` に
  v4 互換を一本化）。
- **依存脆弱性** — 残 1 件＝`glib`（medium）は gtk-rs/Tauri スタックに固定＝**Tauri の GTK バインディング
  更新待ち**（実害小）。
- **会社 `.potx`(7) ＋ CX** — `tests/fixtures/templates/` に **gitignore**（知財・ローカル限定・skipIf のみ参照）。
  再現可能な代替は Dirty_* 合成 fixture 群＋（将来）#143 の双子。
