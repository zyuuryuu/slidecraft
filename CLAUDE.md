# Alledito — Claude Code ガイド

> Tauri v2 + TypeScript + React + PptxGenJS
> YAML/JSON → PPTX 変換デスクトップアプリ

---

## クイックリファレンス

```bash
# 開発
npm run dev              # Vite dev server (localhost:5173)
npm run tauri dev        # Tauri + Vite 同時起動

# テスト
npm test                 # vitest run (918 tests)
npm run test:watch       # vitest watch mode

# ビルド
npm run build            # tsc + vite build
npm run tauri build      # インストーラ生成 (.msi / .dmg / .AppImage)

# リント
npm run lint             # eslint
```

---

## コーディングルール

### R1: 1 ファイル 400 行以下
超過時はモジュール分割する。`layout-engine.ts` は例外的に大きいが、これ以上の肥大化は禁止。

### R2: engine/ は純粋ロジック — DOM / Tauri API 禁止
`src/engine/` 内のモジュールは Node.js / ブラウザ API に依存しない純粋な計算ロジックのみ。
Tauri IPC・DOM 操作は `src/components/` または `src/ipc/` に閉じる。

### R3: テストファーストで実装
新機能・バグ修正は先にテストを書き、失敗を確認してから実装する。

### R4: schema.ts の変更はユーザ確認必須
`DiagramSpec` / `Node` / `Edge` 等の型変更は全モジュールに波及する。変更前に必ずユーザに確認を取る。

### R5: Python 参照コードとの座標互換性を維持
`layout-engine.ts` の座標計算は Python 版 `diagram_renderer.py` と ±1% 以内の誤差で一致すること。
ゴールデンファイルテストで検証する。

### R6: ワークアラウンド禁止 — 根本原因を修正
エラー調査 → 原因特定 → 根本修正の順で対処する。

### R7: PptxGenJS の制約を意識する
`fit: "shrink"` は PowerPoint 側で即時反映されない場合がある。
長いテキストにはレンダラー側でフォントサイズ事前計算を行う。

### R8: 意味の重複禁止 — 一致テスト（agreement test）必須
同じ意味（写像・判定・容量計算など）を 2 経路で計算する場合、(a) 一本化する、または
(b) 両経路の一致テストを置く。どちらも無い変更は差し戻し対象（ADR-0031 G2）。
先例: `resolveBinding.assignments == bindContentByRole`（PR #152）・serializer 新旧経路
byte-identical（PR #156）。

> R1（400行）・R2（engine 純度）・束縛権威（ADR-0030）・循環 import は
> `tests/arch-conformance.test.ts` が機械検査する。凍結/許可リストの運用（ratchet）は同ファイル冒頭を参照。

---

## 禁止事項

- `any` 型の濫用（必要最小限に留める）
- `// @ts-ignore` / `// @ts-expect-error` の安易な使用
- `console.log` デバッグ（開発中の一時利用を除く）
- ハードコードされたシークレット / API キー
- `@vitest.skip` によるテストの無効化
- テストのアサーション弱体化（`toEqual` → `toBeTruthy` 等への格下げ）

---

## 作業の進め方（AI セッション運用・2026-09-28 合意）

- **着手宣言**：まとまった作業（調査・実装・PR・マージ列）に入る前に、**何を／なぜ／どこまで**を
  1〜3 行で宣言してから動く。「なぜ」はユーザの依頼・担当業務（レビュー統括等）・発見した事象の
  いずれかを明示する。唐突な着手はユーザに文脈コストを払わせる。
- **判断基準と委任の範囲**：[ADR-0041](docs/adr/0041-decision-criteria-and-delegation.md)（2026-12-19・オーナー合意）の
  D1〜D5（目的・やらないこと・品質とリリース・後戻りできない約束・見た目）の範囲に入る判断は、自分で決めて事後報告する。
  バグ修正・CI/依存の健全化に加え、この範囲の機能エンハンスも**実装まで**進めてよい。main へのマージ・新しい依存の
  最終承認・署名鍵の生成と保管・外部に出るもの・消すと戻せない操作・基準で決まらない判断はオーナーに確認する。
- **仕様判断の相談は Issue/PR コメントで統括へ**：実装セッションが判断に迷ったら、選択肢の質問 UI で
  ユーザに聞かず、対象 Issue（draft PR があればそのコメント欄）に「統括レビュー宛相談」を 1 コメントで
  書く（形式: ■状況 ■判断が必要な点 ■選択肢と推奨〔根拠・できれば実測〕■残作業）。裁定は同じ場所に
  コメントで返る。相談が出そうな規模なら早めに draft PR を作りそこを窓口にする。
- **軽微な実装判断は相談不要**：Issue の fix 方針の範囲内なら自分で決めて PR 本文に記録する。
- **実装セッションの spawn 運用（2026-10-05 試験運用開始）**：レビュー統括セッションが実装セッションを
  直接起動してよい（ユーザの中継プロンプト貼り付けを省く）。約束事：**1 バッチ 1 セッション**・
  完了条件は **PR 作成まで（マージしない）**・force-push 禁止（git-branching.md）を継承・
  相談は PR コメントで統括へ。spawn されたセッションも Issue 本文を仕様のすべてとして扱い、
  **統括のプロンプトと Issue が食い違ったら Issue と実測を優先**し、その旨を PR 本文に書く
  （統括の思い込みをすり抜けさせないための安全弁）。

---

## 製品名とコードネーム（2026-12-29 オーナー決定）

- **製品名は Alledito**：画面、サイト、ガイド、インストーラなど、使う人が読む所・打つ所に書く。
- **SlideCraft は開発コードネーム**：リポジトリと、変えない内部の名前（識別子・設定の保存先・`SLIDECRAFT_*` など）に使う。
  使う人が読む所には書かない。例外は、改名の説明、上書きの手順、別名のコマンド `slidecraft-mcp`。
- どの名前を変えないかは [ADR-0055](docs/adr/0055-rename-to-alledito.md) の表に従う。残した名前は、移行の計画なしに変えない（切れるものの控え：#1315）。

---

## 文章・用語の規約

読み手（疎結合セッション・後から入る人）が文脈を復元できることを最優先する。対象は
**chat・Issue・PR・commit・docs のすべて**。

- **ジャーゴン（専門用語・プロジェクト固有語）は控えめに**。同じことを平易に書けるなら平易に書く。
- **使うときは、初出でまず 1 行の定義を添えてから使う**。以降は用語だけでよい。
  例：「golden（座標の期待値を固定したスナップショットテスト）に較正する」→ 次からは「golden」。
- **会話固有の略語（`②a` 等）は本文で 1 語説明する**（Issue 自己完結基準と同旨）。定義なしに
  持ち込まない。

---

## コミットメッセージ規約

```
<type>: <簡潔な説明>

<詳細（任意）>

NEXT: <次にやるべきこと — ファイル名と変更内容を1行で>
```

**type**: `feat`, `fix`, `refactor`, `test`, `docs`, `chore`

`NEXT:` セクションはセッション中断時の引継ぎに使用する。

---

## テスト / デバッグ規約

- エラー発生時はまず原因を調査してから修正に着手する
- テストの期待値（snapshot・golden・アサーション）を変えるときは、理由と影響を PR 本文に書いて事後報告する（ADR-0041 D3）。アサーションの弱体化・テストの無効化は禁止（上の「禁止事項」）
- コード変更のみであれば確認不要で進めてよい
- **ローカル緑 ≠ CI 緑**。`npm test` に加え **`npm run lint`** と `npm run build` まで通す
  （CI の `test` ジョブは vitest → 型 → lint を順に走らせるので、前段が落ちると lint が隠れる）。
  **push したら CI の結果を必ず見る**（docs-only は `paths-ignore` で CI が走らない＝緑に見える罠）
- **コーパス走査テストは committed corpus に較正するか `it.skipIf` で守る**。
  会社 `.potx`／CX 等は gitignore でローカルにしか無く、CI では走査対象が減る。
  件数の floor をローカル基準で書くと**ローカル緑・CI 赤**になる（実例: #125 の `ctrTitleLayouts`）

---

## Sub Agent 活用ガイド

**委任に適するタスク**:
- 新しいテストケースの追加
- コードレビュー / 影響範囲分析
- Python 参照コードの調査
- 新アイコン SVG の追加

**委任に不適なタスク**（メインセッションで実施）:
- `schema.ts` の型変更
- `layout-engine.ts` の座標計算ロジック変更
- 複数 engine/ ファイルにまたがるリファクタ

---

## ドキュメント同期ルール

- ファイル作成 / 移動 / 削除時 → 必要に応じて README を更新
- マイルストーン完了時 → 設計書の Phase ステータスを更新

---

## 課題・記録の置き場（Issue 中心）

作業・決定・文脈を置き場で分離する。複数マシン / エージェントで動かすため、**「やること」は
GitHub Issue に集約**する（唯一の共有作業キュー）。

| 置き場 | 中身 | 補足 |
| --- | --- | --- |
| **GitHub Issue** | やること（bug / task / 残作業） | open→closed で追跡・修正コミットは `Fixes #N` で紐づけ・本文に repro / root cause / fix 方針 |
| **ADR**（`docs/adr/`） | 不可逆な決定と理由 | Issue は閉じるが ADR は永続記録 |
| **`docs/design/`** | 設計仕様 | work item でなく coherent な spec |
| **`docs/ROADMAP.md`** | 前方の計画＝高レベルのテーマのみ | 粒度の細かい作業項目は Issue へ |
| **`docs/shipped.md`** | 出荷ログ（1 機能 1 行） | — |
| **memory**（`~/.claude/…`） | ユーザ / プロジェクトの非自明な前提（好み・north star） | 私の作業文脈。Issue で代替しない |

- **バグ / 気になる挙動を見つけたら memory や docs に書かず、`gh issue create` で Issue を切る。**
- commit の `NEXT:` や ROADMAP に残作業プロズを溜めない — Issue 化する。
- `gh issue view` は projects-classic の deprecation で失敗する。本文取得は
  `gh api repos/OWNER/REPO/issues/N --jq '.title, .body'` を使う。

### Issue の自己完結基準（疎結合セッションが単独で取れるように）

各セッションが数件単位で独立に着手できるよう、Issue は**それ単独で読んで着手できる**こと。起票時も
着手時（不足を補う）も、次を満たす：

- **repro / root cause / 触点（`file:line`）/ fix 方針** を本文に書く。
- **現状・着手点** を 1 行：関連コードの現在地と「何が既にあるか」（例:「`inferFunction` は figure も
  判定済＝`master-scorer.ts`。これを復元に使う」）。fresh セッションが最初に読むファイルを示す。
- **壊してはいけない不変条件** を明記：健全テンプレ **byte-identical**・共有 painter / PPTX は
  **golden 必須**・**test-first（R3）**・binding は **no-silent-drop / do-no-harm** 等、該当するもの。
- **受け入れ基準**：先に書くべきテストを 1 行。
- **サイズ**：1 セッションを超えるなら**分割**。依存は本文に「blocked by #N」。会話固有の略語（②a 等）は
  本文で 1 語説明する。

**とりまとめ（triage）**：起票された Issue はこの基準に揃える（不足を補筆・重複を `duplicate` で閉じ・
分割・`good first issue` 付与・依存順の明記）。閉じられた Issue がマイルストーンなら [shipped.md](docs/shipped.md) に 1 行追記。

---

## 設計パラメータ

| パラメータ | 値 | 根拠 |
|-----------|-----|------|
| スライドサイズ | 13.33 x 7.5 inch (16:9) | PowerPoint 標準 |
| ノード最大幅 | 2.5 inch | Python 版準拠 |
| レイヤー間隔 (TB) | 1.2 inch | Python 版準拠 |
| レイヤー間隔 (LR) | 1.8 inch | Python 版準拠 |
| 座標許容誤差 | ±1% | ゴールデンファイルテスト基準 |
| ファイル行数上限 | 400 行 | 保守性確保 |
