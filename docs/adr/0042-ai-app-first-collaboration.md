# ADR-0042: AI 連携の主役を利用者の AI アプリに移す（会話は AI アプリ、配置・検査・採否は SlideCraft）

- Status: Accepted（2026-12-19・オーナー合意。決定カードで A「外部の AI アプリを主役にする」を選択）
- Date: 2026-12-19
- 関係: [ADR-0005](0005-harness-over-model.md)（知能はエンジンに置く）は**変えない**。[ADR-0006](0006-ai-integration-architecture.md)（AI 統合の構成）・[ADR-0017](0017-inapp-offline-ai-runtime.md)（内蔵オフライン AI）・[ADR-0033](0033-mcp-single-control-plane.md)（単一管制）・[ADR-0040](0040-collab-always-on-and-client-approval.md)（協働ホストの常時起動）を**補う**。[ADR-0041](0041-decision-criteria-and-delegation.md) D1 の 3 番目（使っている AI アプリが更新されても連携が止まらない）を具体化する。
- 改訂: 2026-12-25（#978・#979・#980。オーナーが画面案を見て承認）— D2 の出し方を改めた。方針（D1・D3-D5）は変えない。
- 補足（2026-12-26）: D3 の選択の共有と依頼メモは、[ADR-0047](0047-multiple-ai-sessions.md) の段階 2 から、その AI に許可した資料だけが対象になる。
- 比較と根拠の詳細: Claude Doc「AI 連携 UX の作り直し — 先行事例の比較と方針案」（2026-12-19）

この ADR で使う言葉:

- **AI アプリ**: 利用者がふだん使っている AI の製品（Claude Desktop・Claude Code・VS Code の GitHub Copilot・GitHub Copilot CLI・Cursor〔2026-12 から Grok Build〕）。MCP で SlideCraft を道具として呼ぶ。
- **アプリ内 AI**: SlideCraft 自身が LLM を呼ぶ仕組み（`src/ipc/ai.ts` の `generateWithAI`・内蔵オフライン AI・API キー・候補数〔Best-of-N〕）。今の「✨ アシスト」。
- **選択の共有**: GUI で選んでいる資料とスライドを、AI アプリが MCP のツールで読めるようにすること。
- **依頼メモ**: 利用者がスライドに付ける AI 宛てのメモ。AI アプリが一覧として読み、片付けたら完了にする。
- **MCP プロンプト**: MCP の `prompts` 機能。サーバが定型の依頼文を提供し、AI アプリが利用者に選ばせる。

## Context

2026-12-19、オーナーから「AI 連携を、先行事例をもとに、UX は既存を壊す覚悟でベストを探せ」との指示があった。

**先行事例（2026-12 時点・各社の公式ドキュメントで確認）**: Claude for PowerPoint・Copilot in PowerPoint・Gemini in Google Slides はいずれも、利用者が契約済みの強いモデルを文書ツールの横で動かし、文書の中の選択を文脈にする。テンプレの尊重（Claude はスライドマスターを読む・Copilot は Brand Kit）、定型の依頼の 1 クリック化（Copilot の Skills）、生成前の構成案の承認（Gemini・Gamma）、生成後の自動検査（Gamma）が共通の型になった。MCP では、ツールの結果を会話の中の操作できる画面として出す MCP Apps（2026-01-26）が Claude・ChatGPT・VS Code に入った。開発ツールの AI アプリは、MCP サーバをリンク 1 つかコマンド 1 行で登録できる（Cursor の install link・`code --add-mcp`・`copilot mcp add`・`claude mcp add`・`.mcpb`）。

**今の SlideCraft（main c75288a を起動して確認）**:

1. AI の仕組みが 2 つある。アプリ内 AI（✨ アシスト）と、外部の AI アプリが MCP でつなぐ協働（🔗 協働）。協働は「上級者向け」と表示され、登録コマンド・JSON・`.mcpb`・HTTP 直結・接続テストが縦に並ぶ。
2. アプリ内 AI は、ブラウザ版では API キー、デスクトップ版では 2.4〜5 GB のモデル取得が最初に要る。3.8B モデルは編集の指示に不安定（ADR-0017 の実測）。
3. AI の入口が 7 か所に散る（✨ AI ドック・原稿入力の「AIで生成」・提案バーの「✨直す」・テンプレート作成の AI 提案・AI 接続設定・協働の接続設定・タスク履歴）。ドックはタブの中にタブがある。「AIで生成」は原稿入力の裏に開いて操作できない（#832）。
4. アプリ内 AI は「指示 → 生成 → 差分 → 採用」の一往復で、会話で詰められない。
5. AI アプリは GUI の選択を知らない（MCP のツールに選択を返すものが無い）。AI アプリで「このスライドを直して」が通じない。
6. 協働で AI が変えた内容は、該当スライドへの移動とハイライトでしか見えない。変更の一覧と、1 件だけの取り消しが無い。

主な利用者（ADR-0041 D1）は「AI と組んで会社テンプレの資料を作る個人」で、その AI は多くの場合すでに契約済みの AI アプリである。今の UX はその道を奥に置き、品質で劣るアプリ内 AI を手前に置いている。

## Decision

### D1. 会話は AI アプリ、配置・検査・採否は SlideCraft

AI 連携の既定の道を「利用者の AI アプリが MCP で SlideCraft を使う」にする。SlideCraft は、テンプレ通りの決定論の配置・診断・自動修復（ADR-0005）と、AI の変更を見て採否を決める画面を受け持つ。会話・判断・素材集めは AI アプリが受け持つ。

アプリ内 AI は撤去しない。AI アプリを使えない人（オフラインが必須・AI アプリを持たない）のための脇道として、✨ AI パネルの「AI アプリなしで使う」の下に畳む。新しい機能は AI アプリの道から先に作り、アプリ内 AI には同じ機能を追わせない。

### D2. ✨ AI は入口 1 つ、接続の状態で出し方を変える（2026-12-25 改訂）

アシストと協働のタブ分け、タブの中のタブをやめ、入口を ✨ AI の 1 つにする。

1. **つなぐ前＝つなぐ窓**（右から全高・幅 540px・狭い窓では全幅。背景をぼかす）: PC にある AI アプリを調べて選んだ状態で出し、何をどこに書くかを見せてから、主ボタン 1 つで登録する（#979）。登録後は話しかけ方の例と接続待ちを出す。窓の上に「登録 → 話しかける → 許可」の 3 つの手順と今の位置を出す（#988）。つながったら自動で閉じ、一言知らせる。登録できないときは閉じずに理由を出し、手で貼る内容をコピーする方式に切り替える。
2. **つないだ後＝右の列**（幅 300px・ぼかさない）: 接続中の AI アプリ名の 1 行と、AI アプリで頼める定型の依頼・依頼メモ。AI が作業した後は変更の一覧（スライドごとの要約・差分・元に戻す）。AI の 1 回の作業を 1 まとまりにする。「AI の変更に追随」はこの一覧の上に置く。スライドを見ながら使うものなので、編集画面を隠さない。
3. **「AI アプリなしで使う」＝下のパネル**: アプリ内 AI。1 と 2 の下端のリンクから開く。

- **承認は省かない**: 登録の直後でも、初めてつながる AI アプリには承認ダイアログを出す（ADR-0040 D1 のまま）。つなぐ窓より手前に出し、その間は窓の Esc と背景クリックを止める。登録と接続は別の時点・別のプログラムの動作で、登録の操作は、つないできた相手がその AI アプリだという証拠にならないため。
- **登録で書くもの**: 起動コマンド `slidecraft-mcp`（または同梱の node と cli.cjs）の 1 項目だけ。URL やトークンは書かない（ADR-0033）。設定ファイルを直接書くアプリでは、ほかの内容を 1 文字も変えず、控えを同じフォルダに残す。読めない形式のファイルには書かない。
- **ぼかしは外せる**: OS の「透明度を下げる」、Linux の WebView（WSLg を含む）、GPU を使わない描画ではぼかさず、背景を濃くする。
- **スライドが 0 枚のとき**（#980）: 空の 3 枠の代わりに、始め方 3 つ（AI と作る・原稿を貼る・ファイルを開く）を出す。初回の案内（#259）はこの画面にまとめる。

2026-12-19 の決定は「1 枚の下のパネルに 3 つの顔」だった。つなぐ操作が 1280×800 で下に隠れ、つないだ後もスライドを半分覆っていたため、オーナーの指摘（#978）で改めた。

開発者向けの項目（System プロンプトの表示・候補数・Base URL・トークン・HTTP 直結）は既定では見せず、「つながらないとき」の「詳細」か「AI アプリなしで使う」の中に置く。上部バーの常設ボタン数（ADR-0039 の UX 予算）は増やさない。

### D3. AI アプリに「画面の文脈」を渡す

- **選択の共有**: GUI で選んでいる資料とスライド番号を返す読み取りのツールを足す（ホスト接続時のみ。単独〔solo〕では GUI が無いので返さない）。
- **依頼メモ**: スライドに AI 宛てのメモを付けられるようにし、AI アプリが一覧を読み、片付けたら完了にできるツールを足す。メモは資料の中身ではなく作業の状態として持ち、PPTX には出さない。
- **定型の依頼**: 「原稿からデッキを作る（構成案を先に示して了承を得てから作る）」「このスライドを図にする」「全体を見直して課題を直す」を MCP プロンプトとして出す。文面はツール説明と同じく文字数の ratchet（ADR-0031）で守る。

ツールの追加は ADR-0037 の「口は薄く」と ADR-0038 の stateless 化（`docId` を状態のキーにする）に従う。セッションに状態を持たせない。

### D4. AI の変更は一覧で見えて、1 件ずつ戻せる

ホストの確定（`commitMutation`）ごとに「誰が・どのスライドを・何のために」を記録し、GUI の一覧に出す。戻すのは単一管制（ADR-0033）の取り消しを通す。「この変更だけ戻す」をホストの履歴の上でどう実現するか（後の変更と衝突したときの扱いを含む）は、実装の前に設計メモで決める。

### D5. 会話の中にスライドを出すのは SDK v2 の後

MCP Apps でスライドのプレビューを AI アプリの会話に出すことは目標に含めるが、`@modelcontextprotocol/ext-apps` が SDK v2 を前提にするため、#514 の SDK v2 移行の後に行う。新しい依存になるので、着手前にオーナーの承認を取る（ADR-0041）。

## Consequences

- 利用者は API キーもモデルの取得も無しに、契約済みの最新モデルで SlideCraft を使える。AI アプリの更新に SlideCraft の改修無しで乗れる。
- SlideCraft から AI アプリへ話しかけることはできない（MCP では会話を始めるのはクライアント側。サーバからの sampling は 2026-07-28 版で Deprecated）。会話の入口は常に AI アプリになり、SlideCraft の画面は「選ぶ・メモする・確かめる・戻す」に絞られる。
- アプリ内 AI の保守は続くが、機能は増やさない。利用が十分に減ったと分かった時点で、撤去を別の ADR で判断する（利用の計測は持たないので、判断の材料はオーナーの実機確認と Issue になる）。
- 競合との関係: Claude for PowerPoint も会社テンプレへの準拠をうたう。SlideCraft の差は、決定論の配置（同じ原稿なら毎回同じ結果）・黙って欠けない診断・オフラインでも動くこと・PowerPoint が無くても PPTX を出せることにある。この ADR はその強みを AI アプリから使いやすくする方向に寄せる。
- 同じ画面を触る #823 とは、接続先の選択と主ボタンを共通の部品にして重複を作らない。

## 実装の順序

1. MCP: 選択の共有・依頼メモ・MCP プロンプト（新しい依存なし・SDK v1 のまま）。#514 と同じ場所を触るので、ツール名と入出力を先に固める。
2. GUI: ✨ AI パネルを 3 つの顔の 1 枚に作り直す。アプリ内 AI を「AI アプリなしで使う」に畳む（#823 の部品を使う）。
3. GUI＋ホスト: AI の変更の一覧と、1 件ずつの取り消し（D4 の設計メモが先）。
4. 後日: MCP Apps（#514 段 4 と新しい依存の承認の後）。

## References

- Claude for PowerPoint: https://claude.com/docs/office-agents/powerpoint
- Copilot in PowerPoint の Brand Kit と Skills（2026-09）: https://techcommunity.microsoft.com/blog/microsoft-copilot-blog/brand-kit-and-skills-in-copilot-in-powerpoint/4554932
- Gemini in Google Slides（2026-07-22）: https://workspace.google.com/blog/product-announcements/create-on-brand-presentations-in-minutes-with-gemini-in-google-slides
- Gamma 5（2026-10-06）: https://siliconangle.com/2026/10/06/exclusive-gamma-revamps-presentation-platform-to-make-output-look-more-human/
- MCP Apps（2026-01-26）: https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/ ・ ext-apps 2.0.0 README: https://cdn.jsdelivr.net/npm/@modelcontextprotocol/ext-apps@2.0.0/README.md
- 登録方法: VS Code https://code.visualstudio.com/docs/agents/reference/mcp-configuration ・ Copilot CLI https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-mcp-servers ・ Cursor（Grok Build）https://docs.grok.com/build/agents-window/mcp/install-links.md
- Cursor の改名（2026-12-01）: https://thenewstack.io/spacex-cursor-grok-build/
- Issue #514・#823・#824・#832
