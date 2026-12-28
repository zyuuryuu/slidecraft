# Changelog

このプロジェクトの主要な変更点を記録します。形式は [Keep a Changelog](https://keepachangelog.com/ja/1.1.0/)、
バージョニングは [Semantic Versioning](https://semver.org/lang/ja/) に従います（**0.x 系は早期版＝MINOR でも破壊的変更があり得る**）。

出荷済み機能の網羅的な履歴は [docs/shipped.md](docs/shipped.md)、決定の記録は [docs/adr/](docs/adr/) を参照。

## [Unreleased]

### Added

- **グラフの形を増やしました** — 棒グラフを積み上げ・100% の内訳・横棒・増減の内訳（ウォーターフォール）にでき、面グラフも描けます。`labels: true` で値と合計を書き、`highlight` で見せたい棒や系列だけ色を残せます。編集できる PowerPoint のグラフとしても書き出せます（MCP の `charts: "native"`）。効かない指定や、合計の合わない数字はレビューで知らせます。いままでの書き方と見た目は変わりません（[#1062](https://github.com/zyuuryuu/slidecraft/issues/1062)・[ADR-0049](docs/adr/0049-chart-settings.md)）。
- **1 つの資料だけ共有を終える** — 資料の上の帯の「この資料の共有を終える」で、ほかの資料の共有を続けたまま、その資料だけを手元に戻せます。AI が変えた内容は残ります。これまでは、AI との接続を全部止めるしかありませんでした（#1012）。
- **保存していない資料があるときは、閉じる前に確認** — ウィンドウや資料のタブを閉じるとき、保存していない変更があれば「保存する・保存しない・キャンセル」を聞くようにしました。これまでは何も聞かずに閉じて、中身が消えていました。保存したままの資料や、変更を取り消して元に戻した資料では聞きません。macOS の Dock の「終了」とログアウトのときは、まだ確認が出ません（[#1033](https://github.com/zyuuryuu/slidecraft/issues/1033)）。
- 内蔵テンプレート「エグゼクティブ Executive」に引用のレイアウトを足しました。`<!-- quote -->` のスライドは、これまで本文とメモの 2 枠に分かれて出ていましたが、引用文を大きく、発言者をその下に置く専用の見た目になります（#872）。
- 「テンプレート調整」で**色を替えられる**ようにしました。アクセントの色と、鮮やかな帯や背景を持つテンプレートではその色を、候補から選ぶか自由に指定できます。プレビューにすぐ反映され、グラデーションの濃淡も一緒に替わります。文字が読みにくくなる色では警告を出し、「読める明るさにする」で直せます。AI アプリからは MCP の `adjust_template` に `colors` を渡します（#860）。
- **本文の書き方に合わせて、フォームの欄が分かれる** — `<!-- kpi -->` などの印が無い本文も、「田中：日程案」のような行の並び、日付と予定、数字と補足、「前 → 後」、チェックの付いた行、番号つきの手順、見出しの繰り返しを見分けて、「名前・内容」「日付・予定」などの欄で直せるようにしました。どの項目にも「担当：」「期限：」があれば、それが欄の名前になります（印のあるカードなどでも同じです）。項目を足す・消す・並べ替えることもできます。形に合わない本文は、これまでどおり 1 つの欄で出ます。分け方が合わないときは「1 つの欄で直す」で戻せます。直したところ以外の Markdown は変わりません。
- **同じ資料を複数の AI と直せるように** — 利用者や別の会話が変えたスライドを、AI が知らないまま上書きしようとすると断り、今の中身を AI に返します。AI の取り消しは、自分の変更にだけ効きます（#1019）。
- **どの AI が変えたか** — 「AI の変更」に AI の名前が出て、作業のまとまりが会話ごとに分かれます。同じアプリの会話が 2 つ以上あるときは番号が付きます。見ていない間に AI が変えた資料は、タブに印が出ます（#1011）。
- 同じ許可が 2 つの会話から使われているとき、「許可したアプリ」に印を出すようにしました（ADR-0047 D9）。
- AI アプリの確認画面のために、読むだけのツールと足すだけのツールに MCP の印（tool annotations）を付けました。
- **カードのアイコン・色・並びを、フォームで直せる** — layout ブロックのカードごとに、アイコン（57 種類）、アイコンの色、背景の色をボタンから選べます。色はテンプレートの色から選び、薄い背景は薄さを保ったまま色だけ変わります。カードの追加・削除・並べ替えと、1 行に並べる数もフォームで変えられます。足したカードは最後のカードと同じ見た目になり、「1・2・3」の番号は順番どおりに付け直します。直した所以外の Markdown は変わりません（[#1002](https://github.com/zyuuryuu/slidecraft/issues/1002)）。

### Changed

- **AI アプリとつなぐ 3 つの手順が分かるように** — つなぐ画面の上に「登録する → AI アプリで話しかける → 許可する」と今の位置を出します。登録の直後には、アプリの終了のしかた、頼む文、許可した後にすることが順に読めます。Claude は、頼む文を入れた状態で開けます（送信はご自身で行います）。主ボタンの名前は、押して起きることに合わせて「〜に登録する」に変えました（[#988](https://github.com/zyuuryuu/slidecraft/issues/988)）。
- **許可の取り消しを見つけやすく** — ✨ AI の「…」に「許可したアプリ」を足し、そこから取り消せるようにしました（#988）。
- **AI に見えるのは、渡した資料だけになりました** — これまでは、つないだ AI に開いている資料が自動で渡り、共有中のほかの資料も見えていました。これからは資料ごとに渡します。✨ AI の「AI に共有」でできた文（1 回限り・10 分の共有コード入り）を使わせたい会話に送るか、AI からの依頼に画面で［許可］します。AI が作った資料は、その AI がそのまま使えます。渡した資料は「許可したアプリ」に並び、1 件ずつ取り消せます。許可は最後に使ってから 24 時間で切れます（#1008・[ADR-0047](docs/adr/0047-multiple-ai-sessions.md)）。
- **AI は `docId` を毎回渡します（MCP・互換性に注意）** — `docId` の無い呼び出しは `document-not-selected` で断ります。これまでは利用者が画面で見ている資料が対象になり、AI が別の資料を書き換えることがありました。資料をもらうには新しい `request_document` を使います。`select_document` は AI の接続から外し、AI の `close_document` は使う許可を返すだけになりました（資料は利用者の手元に残ります）。SlideCraft を AI アプリだけで使うときの動きは変わりません（#1009・ADR-0047）。
- 内蔵テンプレート 4 種（技術報告・配布資料・Executive・Campaign）の本文スライドの見出しを、約 0.07〜0.1 インチ下げました（下の「Fixed」の 2 行タイトルのため）。`Kicker:` 付きのスライドは、逆に見出しを約 0.06〜0.12 インチ上げました。本文の位置と大きさは変わりません（#1014）。
- **グラフの系列の色をテンプレートに合わせました** — 円・棒・折れ線・レーダー・ガントの色が、どのテンプレートでも同じ青や水色の並びだったのを、テンプレートのテーマの色から順に使うようにしました。足りない分は、その色の明るい色と暗い色で補います。似すぎた色、背景に溶ける色は飛ばします。ガントの「完了」（灰）と「重要」（赤）は変わりません。PowerPoint・プレビュー・編集できるグラフで同じ色です（[#960](https://github.com/zyuuryuu/slidecraft/issues/960)）。
- **AI が見た目を確かめるときの画像を小さく** — AI アプリに渡すスライド 1 枚の画像（MCP `get_slide_image`）を 1280×720 から 960×540 に、全枚の一覧（`get_deck_image`）を長辺 1,568px 以内にしました。画像トークンは 1 枚で 1,196 → 700、30 枚の一覧で 3,588 → 1,540 に減ります（公式の計算式による）。一覧は、どのモデルでも縮小されずに読める大きさです。`columns` を少なく指定して 1 枚に載りきらないときは、サムネイルを読めないほど縮めずに枚数を減らし、続きを `nextStart` で知らせます（[#850](https://github.com/zyuuryuu/slidecraft/issues/850)・[#851](https://github.com/zyuuryuu/slidecraft/issues/851)）。

### Fixed

- **デスクトップアプリの Claude Code だけが入っている PC でも、✨ AI に Claude Code が出るように** — これまでは `claude` コマンドが無いと Claude Code を見つけられませんでした。Claude のデスクトップアプリに入っている Claude Code も探し、それを使って登録します。あわせて、Claude Desktop と Claude Code のそれぞれに登録したとき、アプリのチャット・アプリの Code・ターミナルのどこで使えるかを画面に出すようにしました。`claude` コマンドの無い PC では、チャットと Code の両方で使える Claude Desktop を選んだ状態で出ます（[#1005](https://github.com/zyuuryuu/slidecraft/issues/1005)）。
- **Windows で、AI アプリを開いたまま新しい版を入れられるように** — AI アプリが SlideCraft とつながっている間に `.exe` のインストーラを実行すると、`node.exe` を書き換えられないという窓で止まり、入れ直しが途中のままになっていました。いまのつながりを切らずに、最後まで入るようにしました。AI アプリは、次に開き直したときから新しい版を使います（[#1038](https://github.com/zyuuryuu/slidecraft/issues/1038)）。
- 同じ AI アプリを 2 つ以上開いて別々の資料を作らせると、先につないだ方が切れていたのを直しました。それぞれがつながったまま進められます（#1008）。
- ［許可］を押す前に AI アプリが終了すると、許可した後もずっと拒否されていたのを直しました。次につないだときにもう一度確かめます（#1007）。以前の版ですでに拒否され続けている場合は、「接続を許可したクライアント」で一度［取り消し］てください。
- 共有していないタブを見ている間に AI が作った資料も、すぐにタブに出るようにしました（#1010）。
- 共有中の資料で文字を打っている間に AI がスライドを消したり足したりすると、入力が別のスライドに入ることがあったのを直しました（#1019）。
- 何も開いていない状態で AI が資料を作ると、同じ資料が 2 つのタブに出ることがあったのを直しました（#1034）。
- 見ている資料を AI が閉じたときに、別の資料がそのタブに入ることがあったのを直しました。
- 内蔵テンプレート 4 種（技術報告・配布資料・Executive・Campaign）の本文スライドで、40 字を超えるタイトルの 2 行目が枠からはみ出し、副題に重なる問題を直しました。締めのスライドのタイトルも、内蔵 6 種すべてで 2 行まで入ります（#1014）。
- 「テンプレートの調整」で本文の文字の大きさを変えたとき、対象の枠を文字の大きさから推測していたため、大きくして保存した Executive をもう一度テンプレートとして調整すると、一部の本文だけ変わらないことがある問題を直しました（#872）。
- 内蔵テンプレート「Pitch」と「マガジン」で、`Kicker:` の行が左の色帯の端にかかって読みにくい問題を直しました。色帯の中、見出しのすぐ上に出ます（#1027）。
- 本文カードなど角丸の図形が、設計より丸く、プレビューと PowerPoint で丸みが違う問題を直しました。Executive のカードの角はすっきりした丸みになります。取り込んだテンプレートの角丸も、プレビューが PowerPoint と同じ丸みになります（#1028）。
- プレビューの文字の枠に、PowerPoint と同じ内側の余白（既定は左右 0.1 インチ・上下 0.05 インチ。テンプレートの指定があればその値）を付けました。これまでは余白が無く、プレビューで 1 行の見出しが PowerPoint で 2 行になることがありました。あわせて、枠に入りきらない文字はプレビューでも切らずに、PowerPoint と同じようにはみ出して見せます。書き出した PPTX は変わりません（[#966](https://github.com/zyuuryuu/slidecraft/issues/966)）。
- 横長で低い枠に置いた円グラフの凡例と割合の文字が、約 4.5pt まで縮んでいたのを、9pt 以上で描くようにしました。項目が多いときは、凡例を円の右で複数の列に分けます（[#964](https://github.com/zyuuryuu/slidecraft/issues/964)）。
- アプリ内の AI に図を頼むとき、テンプレートに合わない紺色などの色コードを渡していたのをやめました。AI は色を書かず、図はテンプレートの色で描かれます。色を頼んだときと、意味のある強調だけ色が付きます（[#960](https://github.com/zyuuryuu/slidecraft/issues/960)）。
- 章扉（`<!-- section -->`）の Markdown を AI やスライドエディタが読み出して書き戻すと、書き出した資料から副題と章の一覧が消えることがあったのを直しました（[#1020](https://github.com/zyuuryuu/slidecraft/issues/1020)）。
- 副題つきの章扉で、出力にはちゃんと残る副題を「出力時に消えます」と警告していたのを直しました。レビューの指摘は、章の一覧を入れた後の、実際に書き出すスライドを見るようになりました。目次も同じです（[#870](https://github.com/zyuuryuu/slidecraft/issues/870)）。
- KPI・手順・比較・カードで、文章が枠からはみ出しても何も指摘しなかったのを直しました。項目の見出しと本文を枠ごとに測り、入りきらない枠を知らせます（[#985](https://github.com/zyuuryuu/slidecraft/issues/985)）。
- フォームの本文・列・カードの欄に `---` だけの行を打つと、保存して開き直したときにスライドがそこで 2 枚に割れる不具合を直しました。Markdown には `>---` と書き出し、読み直すと元の `---` に戻ります。スライドの区切りとしての `---` と、これまでの原稿の読み方は変わりません（[#998](https://github.com/zyuuryuu/slidecraft/issues/998)）。
- フォームの本文・列・カードの欄に閉じていない ` ``` ` を打つと、保存して開き直したときに後ろのスライドがすべてそのスライドに取り込まれる不具合を直しました。Markdown には `>` を付けて書き出し、読み直すと元の ` ``` ` に戻ります（[#1017](https://github.com/zyuuryuu/slidecraft/issues/1017)）。
- **AI アプリに返る接続待ちの案内** — 許可を待っているときと、許可の証明に失敗したときの文が、今の画面に無い「協働 パネル」を指していました。画面に出ているダイアログと、取り消しの場所（上部バーの「AI」→「…」→「接続の設定」）を案内するようにしました（#1006）。
- 日本語版 PowerPoint の標準のレイアウト名を持つテンプレートで、箇条書きのスライドが「2 つのコンテンツ」に入り、本文が左半分に寄っていたのを直しました。「タイトルとコンテンツ」に入ります。このレイアウトを元にする「テンプレートを強化」も使えるようになりました（[#1046](https://github.com/zyuuryuu/slidecraft/issues/1046)）。
- レイアウト名に改行や `&` が入ったテンプレートで、名前が「`&#xA;`」「`&amp;`」のまま表示されていたのを直しました。改行は空白 1 つにします。前の表記でレイアウトを固定した原稿と `.scft` も、同じレイアウトで開きます（[#1047](https://github.com/zyuuryuu/slidecraft/issues/1047)）。
- 題名の枠が無いレイアウト（背景だけの「タイトル用」など）が表紙に選ばれ、表紙の題名が出力から消えることがあったのを直しました。題名の枠を持つレイアウトがあれば、そちらに入ります。章扉も同じです（[#1050](https://github.com/zyuuryuu/slidecraft/issues/1050)）。
- 本文の文字が大きい 4:3 などのテンプレートに「テンプレートを強化」で「KPI 4 個」を足すと、数字が小さい枠に、項目名が大きい枠に入っていたのを直しました。前の版で強化したテンプレートでも正しく入ります。新しく強化するときは、項目名の文字を数字の 3 分の 2 までに抑えます（[#1051](https://github.com/zyuuryuu/slidecraft/issues/1051)）。
- 棒グラフと折れ線グラフで、負の値が消えたり上向きに描かれたりしていたのを直しました。棒は 0 の線から下へ伸び、縦軸の範囲も負の値に合わせます。`ymin`／`ymax` を書いて範囲の外に出た値は、レビューの指摘で知らせます（[#1057](https://github.com/zyuuryuu/slidecraft/issues/1057)）。
- グラフの項目名などに年（`2023`）を引用符なしで書くと、図が不正になり、資料全体を書き出せなかったのを直しました。書いたとおりの文字（`2.10` なら「2.10」）で出ます（[#1058](https://github.com/zyuuryuu/slidecraft/issues/1058)）。
- layout ブロックの枠が狭く、「144」が「14」と「4」に分かれるように数字や単語の途中で改行されるとき、レビューの指摘で知らせるようにしました（[#1059](https://github.com/zyuuryuu/slidecraft/issues/1059)）。

## [0.6.0] - 2026-12-26

早期版（0.x）のマイナー版。**1 スライドに複数のビジュアル**（図・表・コード・画像を別々の枠に配置）、**PDF と PNG の書き出し**、**内蔵テンプレート 6 種**（用途別の「Pitch」「Executive」「Campaign」を新設し、技術報告・マガジン・配布資料を作り直し）、**本文の中の表現**（カードや手順を組む layout ブロック・赤丸と赤枠・本文と図の並べ方・表のセル結合）、**スライドのほとんどを直せるフォーム**、**AI アプリとの連携**（常時起動とクライアント承認・依頼メモ・変更の一覧と 1 件ずつの取り消し）、**テンプレの強化・調整**が中心。

> **動作要件の変更（macOS）**：このバージョンから **macOS 12（Monterey）以降**が必要です（以前は 10.13 以降）。Mermaid の図の描画には Safari 17.4 以上（macOS 14.4 以降、または Safari を更新した macOS 12.7／13.6）が必要です。macOS 11 以前をお使いの場合は v0.5.0 を引き続きお使いください。詳細は下の「Changed」の先頭の項目と[インストールガイド](https://zyuuryuu.github.io/slidecraft/guide/installation.html)を参照してください。
>
> **`.scft` の互換性**：複数のビジュアルを持つスライドを含むデッキは `.scft` の形式 version 2 で保存されます。v0.5.0 以前のアプリは形式の version を確認しないため、このファイルを正しく扱えません（2 つ目以降のビジュアルが失われるおそれがあります）。v0.6.0 からは、より新しい形式のファイルを「新しいバージョンで作成されています」と明示して拒否します。複数ビジュアルを使っていないデッキは従来どおり version 1 で保存され、旧版でも開けます。
>
> **内蔵テンプレートの作り直し**：技術報告・マガジン・配布資料は見た目とレイアウト名が変わりました。v0.5.0 のレイアウト名（例 `02_本文（1カラム）`）を `<!-- slide: … -->` で指定した原稿は、警告を出して自動選択に戻ります。保存済みの `.scft` はテンプレートを内包しているので、見た目は変わりません。

### Added

- **PDF の書き出し** — 「📁 ファイル」の「📕 PDF」で、デッキをそのまま PDF に保存できるようにしました。1 スライドが 1 ページで、文字は選択・検索できます。AI アプリからは MCP の `export_pdf` で書き出せます。お使いの Google Chrome か Microsoft Edge を使って作ります（どちらも無いときは案内を出します）。これまでは HTML を書き出してブラウザの印刷から保存する必要がありました。
- **PNG の書き出し** — 「📁 ファイル」の「🖼 PNG（全スライド）」で、全スライドを 1 枚ずつの画像（1920×1080）にして、番号順の ZIP 1 つに保存できるようにしました。AI アプリからは MCP の `export_png` で書き出せます。PDF と同じく、お使いの Google Chrome か Microsoft Edge を使って作ります。
- MCP の新しい版（2026-07-28）で話す AI アプリにも、そのまま答えるようにしました。これまでは古い版（2025）に戻ってもらっていました。古い版の AI アプリも従来どおり使えます。新しい版で問題が出たときは、環境変数 `SLIDECRAFT_MCP_PROTOCOL=legacy` で古い版だけに戻せます。GUI の協働ホストへの中継も 1 リクエストずつの新しい版で行い、`docId` を省いたツールは GUI で人が見ている文書に効きます（中継中は `select_document` を出しません）。`--doctor` は新しい版への対応も確かめます（#514 段 4・#908・[ADR-0045](docs/adr/0045-mcp-modern-era-wiring.md)）。GUI と協働ホストの間も新しい版でつなぎ、変更の知らせはリソースの購読で受けます（つながりが切れたら自動でつなぎ直して取りこぼしを読み直します）。協働ホストへ HTTP で直接つなぐ AI も、`docId` を省くと GUI で見ている文書が対象になります（`select_document` はその接続の既定だけを変えます。#909）。
- **MCP `get_deck_image({onlyChanged:true})`** — 直した後の見た目の再確認で、描画が変わったスライドだけを全枚シートと同じセル寸法で返す（変化が無ければ画像を返さずブラウザも起動しない）。30 枚のデッキで 1 枚直した後の再確認は画像約 3,600 トークンから約 130 トークンに、3 枚なら約 380 トークンになる（画像トークンは公式の計算式による）。描画は決定論なので、変化の判定は描画マークアップのハッシュで厳密に行う（[ADR-0043](docs/adr/0043-visual-check-cost.md)）
- 本文と図・表の並べ方を選べるようにしました。スライドに `<!-- arrange: stack -->` を書くと本文の下に図・表を、`<!-- arrange: fill -->` を書くと本文を主にして空いた場所（本文の下か横）に図・表を置きます。これまでは 2 列のレイアウトで横に並べる方法しかありませんでした。テンプレートにレイアウトは足さず、本文の枠をその場で分けます。並べた結果が窮屈なときや指定が効かないときは診断で知らせます（#855）。
- 画像・表・図の一部を赤丸・赤枠で示せるようにしました。表は `<!-- mark: circle cell="4.2%" "未達" -->` のようにセル（位置・範囲・中の文字）で、図は `node=db` のようにノードで指すので、座標を書かなくても正しい場所に乗ります。画像は `<!-- mark: rect 62% 40% 14% 10% "ここを押す" -->` のように画像に対する % で置きます。矢印つきのラベルは、表の文字や図のノードを避けて置かれます。PowerPoint では動かせる普通の図形になり、無いセルやノードを指したときや書式の誤りはレビューの指摘で知らせます（#858）。
- スクリーンショットの中の部品を赤丸・赤枠で示すとき、AI がだいたいの位置を指すだけで、その下のボタン・入力欄・行・リンク・アイコンの外形に合わせた位置が決まるようにしました（MCP の `snap_mark`）。位置を読むための目盛りつき画像（`get_image_grid`）もあります。だいたいの点からの吸着は、SlideCraft 自身の画面のスクショ（等倍と 2 倍）で 58 点中 48 点（83%）が狙った部品に合い、試作の画面 4 種類では 91% が部品にほぼ一致しました（目分量の座標は 45%）（#858）。
- **表のセル結合** — Markdown の表で、セルに `<<` と書くと左のセルと、`^^` と書くと上のセルと結合できるようにしました。PowerPoint では編集できる結合セルになり、プレビュー・HTML・PDF・PNG も同じ見た目です。見出しのセルを下につなぐと 2 段の見出しになります。結合できない書き方は文字のまま描き、レビューの指摘 `table-merge-invalid` で知らせます（[ADR-0046](docs/adr/0046-table-merged-cells.md)）。
- **layout ブロック** — ` ```layout ` に HTML/CSS の安全な部分集合を書くと、本文の枠の中にカード・アイコンの並び・番号付きの手順を組めます。PowerPoint では角丸の四角・テキストボックス・アイコンの図形になり、そのまま編集できます。色と書体はテンプレのものだけを使い、はみ出しや読みにくい配色は診断に出ます（#854・ADR-0044）。画像（円形・角丸の切り抜き）と簡単な SVG の図形も置けます（#856）。見出しや段落の一部だけを太字・斜体・色にできます（#857）。色は PowerPoint のテーマ色として入るので、PowerPoint で配色を替えると一緒に変わります（#880）。文字は段落ごとに PowerPoint の 1 つの段落として入り、PowerPoint で直すと折り返しが流れ直します（#881）。
- **スライドのほとんどを、フォームで直せるように** — スライドエディタの「フォーム」に、表・カード・KPI・手順・赤丸と赤枠・コード・並べ方・ノートなどの入力欄を足しました（それぞれは下の 4 項目）。これまではプレビューにあるのにフォームには何も出ず、Markdown を書き換えるしかないものがありました。入力欄の無いもの（自動で作る目次、2 枚目以降の画像、使えない書き方を含む layout ブロックなど）は 1 行ずつ出て、「Markdown で編集」を押すと該当する行が開きます。直したところ以外の Markdown は変わりません（図だけは、元の記述の書式が整え直されることがあります）（[#989](https://github.com/zyuuryuu/slidecraft/issues/989)・[#991](https://github.com/zyuuryuu/slidecraft/issues/991)）。
- **KPI・手順・カード・比較を、フォームで項目ごとに直せるように** — スライドエディタの「フォーム」で、KPI は「名前・値・補足」、手順・カード・比較は「見出し・内容」の欄に分かれ、項目を足す・消す・並べ替えることもできます。手順の「今ここ」もその場で付けられます。欄の名前は「題名」「本文」「結論」のような普段の言葉になり、題名が先頭に来ます。使っていない欄は「＋ 副題」のようなボタンに畳みました。図は、箱の名前と矢印の文字を先に出し、元の記述は畳んであります（[#990](https://github.com/zyuuryuu/slidecraft/issues/990)）。
- **フォームでスライドの設定を変える** — スライドエディタの「フォーム」に「スライドの設定」を足し、本文と図・表の並べ方、見せ方（ふつう・大きな 1 文・引用）、章の始まり、ノートを、Markdown に切り替えずに変えられるようにしました。使っていないスライドでは畳んであり、そのスライドで効かない選択肢は理由を出して押せなくします。ノートに `---` や `<!-- … -->` を書いても、スライドの区切りや記法としては読まれません（[#992](https://github.com/zyuuryuu/slidecraft/issues/992)）。
- **表・赤丸と赤枠・コードをフォームで直せる** — 表はマス目で出て、文字の書き換え、行と列の追加・削除、結合の解除ができます。マスを選んで赤丸・赤枠を付けたり消したりでき、行や列を足し引きしても、印と結合は同じマスに付いたままです。図は箱の名前から選んで、画像はフォームの中の画像の上でドラッグして印を付けます。コードは中身と言語を直せます（[#989](https://github.com/zyuuryuu/slidecraft/issues/989)）。
- **カードの文字をフォームで直す** — layout ブロック（カードなど）の見出しと内容を、スライドエディタの「フォーム」でカードごとの欄から直せるようにしました。途中に太字や色が入った文は、その部分ごとの欄になります。配置・色・アイコンと、使えない書き方を含むブロックは、これまでどおり Markdown で直します（#993）。
- **MCP `get_user_focus`（選択の共有）と定型の依頼（MCP プロンプト 3 本）** — AI アプリから「このスライドを直して」が通じるように、GUI で見ている文書と選んでいるスライドを AI が読めるようにした（協働のみ・AI に共有していない文書の中身は返さない）。あわせて `make_deck`（章立てを先に確認してから作る）・`fix_selected_slides`・`review_deck` を MCP プロンプトとして出す（[#847](https://github.com/zyuuryuu/slidecraft/issues/847)・[ADR-0042](docs/adr/0042-ai-app-first-collaboration.md) 段 1）
- **MCP 依頼メモ（AI 側）** — スライドに付けた AI 宛てのメモ（例「ここを図にしたい」）を、AI アプリが `list_request_memos` で読み、片付けたら `resolve_request_memo` で完了にできるようにした（協働のみ・本文は AI から変えられない・共有していない文書のメモは見せない）。メモはスライドの挿入・移動・削除・複製・取り消しの後も同じスライドを指す。メモは ✨ AI パネルとスライド一覧のサムネイルから付ける（[#862](https://github.com/zyuuryuu/slidecraft/issues/862)・[ADR-0042](docs/adr/0042-ai-app-first-collaboration.md) D3）
- **AI の変更の一覧と 1 件ずつの取り消し** — 協働で AI が行った変更を起きた順に記録し、AI の 1 回の作業ごとにまとめ、1 件またはまとまりごとに戻せるようにした。戻すのはそのスライドだけで、後から行った変更は残る。そのスライドが後から変えられていれば上書きせずに断る。一覧は ✨ AI パネルに出る（[ADR-0042](docs/adr/0042-ai-app-first-collaboration.md) D4・[設計メモ](docs/design/ai-change-list.md)）
- **スライド一覧に依頼メモの印** — AI 宛ての依頼メモが残っているスライドは、一覧の番号の横に 💬（2 件以上なら件数も）が出ます。押すとそのスライドを選んで ✨ AI パネルを開きます。AI がメモを完了にすると印は消えます（[#862](https://github.com/zyuuryuu/slidecraft/issues/862)）。
- **サムネイルから AI への依頼メモを付ける** — スライド一覧のサムネイルにポインタを乗せると出る 💬 を押すと、すぐ下に入力欄が開き、✨ AI パネルを開かずにメモを付けられます（Enter で付ける・Shift+Enter で改行・Esc でやめる）。書いている間に AI がスライドを挿入・移動しても、書き始めたスライドに付きます。AI アプリに見えている資料でだけ使えます（[#862](https://github.com/zyuuryuu/slidecraft/issues/862)）。
- **テンプレを強化：比較・カード 3 枚・KPI 行の合成＋MCP `augment_template` / `adjust_template`**（段 3）— 「テンプレを強化」が N 列に加えて比較（左右 2 案）・カード 3 枚・KPI ×3／×4（見出し＋本文の組）のうちテンプレに無い構造をまとめて合成する（名前 `<元名> +2Compare` 等・幾何と文字比は内蔵 `LayoutDef` から導出・確認ダイアログに足すもの／足さないものを一覧）。MCP（単独・協働の両方。協働では差し替えたテンプレートが GUI にも反映される・[#616](https://github.com/zyuuryuu/slidecraft/issues/616)）では `augment_template({structures?, rule?})` と `adjust_template({recipe})` が開いている doc のテンプレを派生に差し替える（元テンプレ不変・毎回「元＋レシピ」から 書体置換→倍率→合成 の固定順で作り直す）。`get_deck_issues` は溢れ（`*-overflow`）があるときだけ「本文を 0.9 倍にすると溢れ N→M 件」の info（`overflow-scale-hint`）と `adjust_template` の hint を 1 件足す（[#568](https://github.com/zyuuryuu/slidecraft/issues/568)・[#570](https://github.com/zyuuryuu/slidecraft/issues/570) 段 3）
- 会社のテンプレートに枠が足りず KPI や手順の 3 つ目が消えるとき、警告が「テンプレートを強化」で直ることを知らせ、その横のボタンからそのまま強化できるようにしました。強化しても入らないときは案内しません。AI アプリには、作る前に足りないレイアウトを伝え、次の一手として `augment_template` を示します（[#972](https://github.com/zyuuryuu/slidecraft/issues/972)）。
- **MCP `set_review_rules`** — レビュー規則（句読点など）を規則 id ごとに on/off できる lint トグル。off の規則は `get_deck_issues` 等の診断に出ず、`get_authoring_guide` の `activeReviewRules` で `level:"off"`、`get_deck_issues` の `disabledReviewRules` で何が off か分かる。状態はドキュメントのセッション内だけ（deck には保存しない）。既定は全 on＝診断は従来どおり（[#247](https://github.com/zyuuryuu/slidecraft/issues/247)）
- **MCP `get_deck_image` / `get_deck_html`** — deck 全枚のサムネイルを 1 枚の PNG（格子・各セルに 0-based index）／自己完結 HTML で返す。AI の仕上がり確認が「1 枚ずつ `get_slide_image`」の往復（#516 実測 29 回）から 1 回になる。各セルは `get_slide_image` と同一の共有描画の縮小で、既存の rasterizer で 1 回だけ撮る（合成ライブラリ・第 2 の描画経路なし）。既定 5 列・最大 30 枚・幅 1920px、超過分は `truncated`＋`nextStart`（[#522](https://github.com/zyuuryuu/slidecraft/issues/522)・[ADR-0037](docs/adr/0037-mcp-surface-realignment.md) D3）
- **Windows / Linux のインストーラも `slidecraft-mcp` ランチャを PATH に置く** — macOS cask と同じ `claude mcp add slidecraft -- slidecraft-mcp` の 1 行で登録できる。Windows は `slidecraft-mcp.cmd`（同梱 `node.exe` で `cli.cjs` を起動）をインストール先に同梱し、NSIS（インストーラフック）/ MSI（WiX フラグメント）が**ユーザ PATH** に追加・アンインストールで除去。Linux の `.deb`/`.rpm`/AppImage は `/usr/bin/slidecraft-mcp` を同梱。CI の Linux smoke が実 `.deb` を展開してランチャ起動まで検査する（[#519](https://github.com/zyuuryuu/slidecraft/issues/519)・ADR-0022・ADR-0038 D5）
- **Claude Desktop 用 `.mcpb` バンドル** — リリースに `slidecraft-darwin-arm64.mcpb` / `slidecraft-win32-x64.mcpb` を添付。ダブルクリックで Claude Desktop に導入でき、JSON の手編集が要らない。manifest ＋ `cli.cjs` ＋同梱 Node（Claude Desktop 内蔵 Node に依存しない）で、MCPB 公式パッカー（`@anthropic-ai/mcpb`・lockfile で固定）が schema 検証して作る。✨ AI パネルにこの OS 用の `.mcpb` のダウンロードボタン（最新リリースに無い・Linux・取得失敗はそれぞれ理由を表示）（[#517](https://github.com/zyuuryuu/slidecraft/issues/517)）
- **接続診断 `slidecraft-mcp --doctor`** — サーバが自分自身を stdio で起動し、`server/discover`（-32601 応答）・`initialize`（版）・`tools/list`（本数）・モード（solo / forward）・`--root` を 1 画面に出す。OK で終了コード 0、失敗は理由と子の stderr を出して 1。✨ AI パネルの「接続を確認」ボタンも同じ診断を同梱 node で実行して表示する（[#517](https://github.com/zyuuryuu/slidecraft/issues/517)）
- **PPTX のグラフをネイティブ chart で書き出すオプション**（段 1）— MCP `export_pptx` に `charts: "native"` を渡すと `pie` / `xychart`（棒・折れ線・混在）/ `radar` が PowerPoint のネイティブグラフ（データ埋め込み・「データの編集」で数値や色を直せる）になり、結果に `charts: {native, shapes}` の件数が載る。既定 `"shapes"` は従来どおり（byte-identical）。プレビュー・HTML・`get_slide_image` は図形描画のままで近似（[#554](https://github.com/zyuuryuu/slidecraft/issues/554)）
- **テンプレを強化（足りない N 列レイアウトの合成）** — 取り込んだテンプレートに 3 列（2 列）の本文レイアウトが無いとき、取り込み結果バーの「テンプレを強化」でタイトル＋本文 1 枠の基本レイアウトを複製・本文枠を等幅に分けた新レイアウトだけを追加する。体裁はマスターから継承し、本文サイズは列数に応じて PowerPoint のサイズ一覧で段下げ（engine は比率規則 ×0.875／×0.75 も選択肢として持つ・GUI は既定の段規則）。既存レイアウトは byte-identical、合成後に読み込み直して既存の読み込み結果・N 列の分類・1:1 全単射を検査してから適用、元 `.pptx` は書き換えず別マスターとして登録。診断に案内 `missing-column-layout`（info）を追加（[#568](https://github.com/zyuuryuu/slidecraft/issues/568) 段 2）
- **テンプレ調整（書体・文字サイズの一括調整）**（段 2）— マスター選択メニューの「テンプレ調整（書体・サイズ）…」で、今のテンプレートの見出し／本文の書体と、タイトル・本文・その他の文字サイズの倍率を選ぶと、プレビューに即反映された派生テンプレートを「（調整）」として追加できる。書体はテーマ（`script="Jpan"` を含む）に加え、既定ではレイアウトに実名で直書きされた同じ書体も置き換え（「テーマのみ」も選べる）、テーマと違う書体（Consolas 等）は残す。サイズはマスター `txStyles` とマスター／レイアウトの全 `defRPr@sz` に掛け、0.5pt 単位・1〜400pt に収める。元テンプレートは変更せず、調整しなければ byte-identical。診断・自動分割はテンプレート側のサイズを読む従来の 1 経路のまま（[#570](https://github.com/zyuuryuu/slidecraft/issues/570)）
- **1 スライドに複数のビジュアル** — 図・Mermaid・表・コード・画像を 1 スライドに 2 つ以上書くと、出現順に別々の本文枠へ配置して描く（表と図の重なりを解消）。図 2 つは 2 図レイアウト、本文＋ビジュアルは段組レイアウトへ。枠が足りないものは `figure-dropped`（info）で知らせる。スライド編集欄に「ビジュアルの一覧」（順序の入れ替え・削除・2 つ目以降の図の編集）、MCP `set_slide_diagram` に何番目の図かを指す `figure`。ビジュアルが 1 つのスライドの出力は従来と同一（[#392](https://github.com/zyuuryuu/slidecraft/issues/392)・[#673](https://github.com/zyuuryuu/slidecraft/issues/673)）
- **プリセット テンプレート「Pitch」「Executive」「Campaign」** — セールスピッチ（ワインレッドの縦帯・35 レイアウト）、エグゼクティブ（チャコールの地に金の 1 色・本文を角丸のカードに載せる・31 レイアウト・密度の目標帯診断 `density-target`）、マーケ（生成りの地のエディトリアルな構成・全面画像＋キャプション・画像の並置・31 レイアウト）を内蔵テンプレートに追加し、見本の原稿 `samples/manuscript-05〜07` を同梱。2 列の本文・グラフ・表・KPI・比較・引用・アジェンダなどのレイアウトを持つ。地と色の面はグラデーションで、PowerPoint のグラデーション塗りとして書き出すのでそのまま編集できる。全面画像のキャプションの背後には、写真の明るさに関係なく読めるよう半透明の帯を描く。MCP の単独モード（GUI の協働ホストが無いとき）の組み込みテンプレートにも同じ 3 種を追加（[#595](https://github.com/zyuuryuu/slidecraft/issues/595)・[#596](https://github.com/zyuuryuu/slidecraft/issues/596)・[#598](https://github.com/zyuuryuu/slidecraft/issues/598)・[#694](https://github.com/zyuuryuu/slidecraft/issues/694)・[#715](https://github.com/zyuuryuu/slidecraft/issues/715)・[#822](https://github.com/zyuuryuu/slidecraft/issues/822)・[#837](https://github.com/zyuuryuu/slidecraft/issues/837)・[#838](https://github.com/zyuuryuu/slidecraft/issues/838)・[#840](https://github.com/zyuuryuu/slidecraft/issues/840)）
- **`<!-- statement -->`／`<!-- quote -->` マーカーと CTA の締め** — 1 文のステートメントと引用＋帰属を専用レイアウトへ届ける。「次のステップ」「お問い合わせ」は締めのレイアウトへ。該当レイアウトが無いテンプレでは通常の本文に置いて `marker-layout-missing`（info）で知らせる（[#593](https://github.com/zyuuryuu/slidecraft/issues/593)・[#662](https://github.com/zyuuryuu/slidecraft/issues/662)）
- **AI 編集の部分適用（ops）** — AI パネルの 1 枚編集・一括編集・推敲で、AI が変えた欄（`setField`）・表のセル／グラフの値／ガントのタスク／KPI（`setCell`・`setSeriesValue`・`setTask`・`setCard`）だけを JSON 配列で返し、アプリが決定的に適用する。MCP `set_slide_markdown` も同じ配列を受け付ける。適用できない op は飛ばして知らせる（[#106](https://github.com/zyuuryuu/slidecraft/issues/106)・[#629](https://github.com/zyuuryuu/slidecraft/issues/629)・[#631](https://github.com/zyuuryuu/slidecraft/issues/631)）
- **協働ホストの常時起動と AI クライアントの承認** — GUI を起動すると協働ホスト（127.0.0.1 のみ）が立ち上がり、初めて接続してくる AI クライアントは GUI のダイアログで承認する（既定は拒否・許可の一覧と取り消し・承認は keychain に保存）。単独で起動した `slidecraft-mcp` は、後から GUI が起動するとそちらへ自動で乗り換える。`--doctor` は協働ホストの有無も表示する（[ADR-0040](docs/adr/0040-collab-always-on-and-client-approval.md)・[#688](https://github.com/zyuuryuu/slidecraft/issues/688)）
- **長いタイトルの自動縮小と新しい診断** — タイトルが枠に収まらないときは文字サイズを最大 30% まで下げて収め、それでも溢れるときだけ `title-overflow` で警告する。ほかに、図が読めない大きさまで縮んだとき（`diagram-node-shrink`）、図の書式が不正なとき（`diagram-invalid`・`validate_deck` は `ok:false`）、KPI の値が 1 行に収まらないとき（`kpi-value-overflow`）、役割の枠が無い行を本文へ救済したとき（`field-row-rescued`）を知らせる（[#437](https://github.com/zyuuryuu/slidecraft/issues/437)・[#473](https://github.com/zyuuryuu/slidecraft/issues/473)・[#587](https://github.com/zyuuryuu/slidecraft/issues/587)・[#643](https://github.com/zyuuryuu/slidecraft/issues/643)・[#597](https://github.com/zyuuryuu/slidecraft/issues/597)）
- **MCP の呼び出しログ（既定 OFF）** — `slidecraft serve --metrics <path>`／環境変数 `SLIDECRAFT_MCP_METRICS` で、ツール呼び出しを 1 行ずつローカルの JSONL に記録する（本文・画像・エラー文は記録しない・外部送信なし）。集計は `npm run mcp:metrics`（[#512](https://github.com/zyuuryuu/slidecraft/issues/512)）
- **新規デッキ生成で書式の壊れた枚だけを作り直す** — 生成結果に書式違反があった枚だけを 1 回だけ再生成し、直ったときに限り差し替える。直らなければ従来どおり違反部分を除いて知らせる（[#107](https://github.com/zyuuryuu/slidecraft/issues/107)）

### Changed

- **図の色がテンプレートに合うようになりました** — 色を指定していない図の箱・線・文字を、テンプレートのテーマ色で描きます。これまではどのテンプレートでも紺でした。フローチャート・シーケンス図・レーン・年表・四象限・KPI カードが対象で、KPI カードと四象限のマスは淡い地になります。テーマの明るい色も暗い会社のテンプレートでも、箱はアクセント色、文字は白か黒の読める方になります。原稿で色を書いた図と、円グラフや棒グラフの系列の色は変わりません（[#945](https://github.com/zyuuryuu/slidecraft/issues/945)・[#974](https://github.com/zyuuryuu/slidecraft/issues/974)）。
- **行の少ない表の文字が大きくなりました** — 枠に余裕のある表は、文字を本文のサイズまで大きくし、行を伸ばしすぎずに枠の上に寄せます。これまでは枠いっぱいに伸びたマスに 11pt の文字でした。行数の多い表は変わりません（[#949](https://github.com/zyuuryuu/slidecraft/issues/949)）。
- **内蔵テンプレートの本文を読みやすく** — 本文は配布資料を除いて 16pt 以上にし、行間と段落の間隔を広げました。箇条書きが少ないスライドは、上に張り付かないように本文を少し下げて置きます。文字の大きさはスライドごとに変わりません（[#977](https://github.com/zyuuryuu/slidecraft/issues/977)）。
- **手順のスライドを、番号つきの矢印にしました** — `<!-- step -->` で書いた 3 段・4 段の手順が、内蔵テンプレート 6 種すべてで左から右へ並び、番号の入った矢印と、太字で大きめの手順名が付きます。これまでは番号も矢印も無く、ただの箇条書きに見えました。矢印は手順の数だけ描かれ、PowerPoint では編集できる図形になり、色はテーマに合わせて変わります（#975）。
- **箇条書きの多いスライドは、以前より早く分割されます** — 収まるかどうかの見積もりを、PowerPoint の字下げと段落の間隔に合わせたためです。下の「Fixed」の先頭の項目を参照してください（[#954](https://github.com/zyuuryuu/slidecraft/issues/954)）。
- **macOS 版の動作要件を macOS 12（Monterey）以降に** — Mermaid 12 は WebKit 17.4 相当の WebView が要り、macOS ではそれが Safari 17.4（Monterey 以降に提供）にあたる。アプリの `minimumSystemVersion`（Tauri 既定は 10.13）を 12.0 に上げ、Homebrew cask も `depends_on macos: ">= :monterey"` で揃えた。図の描画には Safari 17.4 以上が要ることをインストールガイドと README に記載（[#800](https://github.com/zyuuryuu/slidecraft/issues/800) B5・[#642](https://github.com/zyuuryuu/slidecraft/issues/642)）
- MCP サーバと協働クライアントを、2027 年 1 月末に保守が終わる MCP SDK v1（`@modelcontextprotocol/sdk` 1.32）から v2（`@modelcontextprotocol/server`・`client`・`node` 2.x）へ移しました。AI アプリ側の設定は変わりません。ツールの一覧と結果の形は同じで、違いは 3 点です。ツールの入力スキーマの `$schema` が JSON Schema 2020-12 になり、`execution.taskSupport` が付かなくなり（一覧は約 8% 小さくなります）、存在しないツールの呼び出しは仕様どおり JSON-RPC エラー（-32602）で返ります。express など v1 が引き込んでいた依存 76 個が外れ（新たに入るのは 6 個）、協働ホストの同梱物は約 190KB 小さくなりました（#514 段 3）。
- 自作のテンプレートで、画像 1 枚＋箇条書きのスライドが「画像つきカード 3 枚」のような繰り返し用のレイアウトに自動で選ばれ、本文が 1 枚目のカードに押し込まれて欠けることがなくなりました。繰り返し用のレイアウトは、カード・手順などのスライドにだけ使います（#836）。
- 配布資料「公文書高密度」のデザインを作り直しました。白地に深緑の 1 色、表紙は二重罫の枠、本文は帯なしで情報量を確保します。2 列は等幅と主従（要点と詳細）の両方を選べます。レイアウトは 13 種から 31 種に増えました（#842）。旧版のレイアウト名（03_サマリと詳細 など）で固定した原稿は、警告を出して自動選択に戻ります。
- 技術報告「スタンダード水色」（既定のテンプレート）のデザインを作り直しました。白地に明るい青の 1 色で、見出しの下に短い青の罫線、表紙の右に青の面と点の並び、章扉は青の地です。レイアウトは 13 種から 34 種に増え、図＋説明のスライドで本文が画像に隠れることもなくなりました（#841）。旧版のレイアウト名（02_本文（1カラム） など）で固定した原稿は、警告を出して自動選択に戻ります。
- ビジュアルデッキ「マガジン」のデザインを作り直しました。墨の縦帯に見出しを置き、表紙は全面コーラルに大きな墨の円、地と面はグラデーションです。レイアウトは 13 種から 35 種に増えました。画像 1 枚＋箇条書きのスライドが画像 3 連の枠に入って本文が欠けることもなくなりました（#839・#836）。旧版のレイアウト名（00_表紙 など）で固定した原稿は、警告を出して自動選択に戻ります。
- **スライドが無いときの画面を、始め方 3 つに** — 空の 3 つの枠の代わりに「AI と作る」「原稿を貼る」「ファイルを開く」（PowerPoint か SlideCraft のプロジェクト）を出します。起動時に重ねて出していた案内は、この画面にまとめました（[#980](https://github.com/zyuuryuu/slidecraft/issues/980)）
- **✨ AI を作り直しました** — 「アシスト」と「協働」のタブ分けをやめ、ふだん使っている AI アプリ（Claude・Copilot など）を主役にしました。つなぐ前は、右から出る専用の窓で接続だけに集中できます。つながると窓は自動で閉じ、スライドがすべて見えます。つないだ後の ✨ AI は右の細い列で、AI アプリでの頼み方・AI に伝わっている選択・依頼メモと、AI が変えた内容の一覧（作業ごと・差分・1 件ずつ戻す）を、スライドを隠さずに出します。API キーや内蔵 AI で使うアプリ内の AI は「AI アプリなしで使う」から開きます（[ADR-0042](docs/adr/0042-ai-app-first-collaboration.md) D2・[#952](https://github.com/zyuuryuu/slidecraft/issues/952)・[#978](https://github.com/zyuuryuu/slidecraft/issues/978)）
- **AI 接続設定を簡素化** — 既定で見えるのはプロバイダ・モデル・API キーだけにし、候補数（Best-of-N）・Base URL の手入力・ローカルモデル限定は 1 つの「詳細」に畳んだ（Base URL は既定の値が無い Custom のときと、モデル一覧が取れないときは見える）。「上級設定」は「詳細」に改名。設定の項目は増減なし。開く場所は ✨ AI パネルの「AI アプリなしで使う」と、原稿入力の「✨ AIで生成」（[#823](https://github.com/zyuuryuu/slidecraft/issues/823)・[#950](https://github.com/zyuuryuu/slidecraft/issues/950)）
- **AI アプリとの接続を、確認 1 回に** — PC に入っている AI アプリ（Claude Code・Claude Desktop・GitHub Copilot・VS Code + Copilot・Cursor〔Grok Build〕）を見つけて選んだ状態で出し、何をどこに書くかを見せてから登録します。コマンドや設定をコピーして貼る必要がなくなりました。設定ファイルを書くときは slidecraft の 1 項目だけを足し、ほかの設定は変えず、元のファイルの控えを残します。登録できないとき（アプリが見つからない・設定ファイルを読めないなど）は、理由を出して、手で貼る内容をコピーします。初めてつながるときの許可の確認は、これまでどおり出ます（[#520](https://github.com/zyuuryuu/slidecraft/issues/520)・[#530](https://github.com/zyuuryuu/slidecraft/issues/530)・[#823](https://github.com/zyuuryuu/slidecraft/issues/823)・[#979](https://github.com/zyuuryuu/slidecraft/issues/979)）
- **アプリアイコンを新しくした** — 仮の「S」1 文字のアイコンを、波括弧 `{ }` で囲んだスライドの絵（ティールの地）に替えた。macOS は OS の角丸の枠に合わせた余白つき、Windows は小さいサイズでも読めるよう余白なしの絵から作る。ブラウザ用の favicon（Vite の初期ロゴのままだった）も同じ絵にした。元の SVG と作り直し方は `src-tauri/icons/source/` にある
- **既定テンプレートが「技術報告 スタンダード水色」に変わり、内蔵テンプレートは 3 本に**（別にプリセット 3 種を足して計 6 本）— 開発用だった Midnight Executive（canonical 30 レイアウト）は同梱をやめ、入力サンプル `samples/templates/` に移した（MasterPicker「＋取込」で従来どおり使える）。起動時の読み込みはマスターレジストリ経由の 1 本にまとめ、読み込みに失敗したら黙らずにトーストで知らせる（以前は失敗すると通知なしでテンプレの無い白いプレビューになっていた）。テンプレが無いときのレイアウト選択欄は「自動」だけを出し、Markdown の `<!-- slide: -->` 補完は読み込み中テンプレのレイアウト名を出す。自分のテンプレートを使う場合の出力は従来と同一（[#117](https://github.com/zyuuryuu/slidecraft/issues/117)）
- **上部バーを文書の操作だけに（12 → 7 ボタン）** — 言語・配色・ヘルプを ⚙ にまとめ、ボタン名を用途が分かる語に（「📝 原稿入力」「🎨 テンプレート：<名前>」「📁 ファイル」）、呼び名を「テンプレート」に統一。更新通知・取り込み結果・テンプレ調整の帯は 1 本の通知枠に。メニューとダイアログを shadcn/ui の部品に置き換え、キーボード操作（矢印・Esc・フォーカスの戻り）を揃えた。HTML 書き出しの遷移はファイルのメニュー内の 1 行で選ぶ。狭い窓ではテンプレート名や協働中の表示を短くして重ならないようにした（[#613](https://github.com/zyuuryuu/slidecraft/issues/613)・[#614](https://github.com/zyuuryuu/slidecraft/issues/614)・[#692](https://github.com/zyuuryuu/slidecraft/issues/692)・[#724](https://github.com/zyuuryuu/slidecraft/issues/724)・[#650](https://github.com/zyuuryuu/slidecraft/issues/650)・[#741](https://github.com/zyuuryuu/slidecraft/issues/741)・[#750](https://github.com/zyuuryuu/slidecraft/issues/750)）
- **テンプレートの操作をメニュー 1 か所に** — 🎨 のメニューに「選ぶ／取り込む／加工する／新規」の 4 区画で集め、「テンプレを強化」は取り込み直後だけでなくどのテンプレートにも使える（[#612](https://github.com/zyuuryuu/slidecraft/issues/612)）
- **協働中に止まっている操作と、その理由を通知枠に 1 行で出す**（[#689](https://github.com/zyuuryuu/slidecraft/issues/689)）
- **協働中も、AI と共有していない他のデッキは操作できる** — 編集ロックをタブごとにし、共有中のデッキだけを止める。協働中でも `.scft` を開く・原稿入力（新しいタブで開く）・他のタブを閉じることができ、止まっている操作は理由を表示する（[#774](https://github.com/zyuuryuu/slidecraft/issues/774)）
- **Mermaid 12 へ移行** — 既存デッキの図の配置は変えない設定に固定（円・二重円のノードだけ上流の修正で少し大きくなる）。MCP サーバの同梱物からは使わないレイアウト（ELK・grid・layered）を外した（[#642](https://github.com/zyuuryuu/slidecraft/issues/642)・[#803](https://github.com/zyuuryuu/slidecraft/issues/803)）
- **AI 編集で op の配列が不正なときは本文を書き換えずに拒否** — 系統の違う op を混ぜた配列や形の崩れた配列を、これまでは配列の文字列のまま本文に入れていた。今後はスライドを変えずに「何番目の op の何が不正か」を返す（MCP は `invalid-argument`）（[#764](https://github.com/zyuuryuu/slidecraft/issues/764)・[#776](https://github.com/zyuuryuu/slidecraft/issues/776)）
- **テキストだけの編集で画像を引き継ぐ** — AI 編集の結果に画像が含まれていなくても、元のスライドの画像を残す（図・表・コードと同じ扱い）。画像を消すのは画像の削除操作で行う（[#665](https://github.com/zyuuryuu/slidecraft/issues/665)）
- **Claude の接続表示は API キーを確認してから「使用中」に** — Models API で 1 回確認し、無効なキー・権限不足・不通・一覧に無いモデルをそれぞれ表示する。一時的な失敗は記憶しない（[#691](https://github.com/zyuuryuu/slidecraft/issues/691)・[#712](https://github.com/zyuuryuu/slidecraft/issues/712)）
- **MCP のツール説明文と SKILL.md を短く** — 毎セッション送られる説明文を約 24% 削り、削った約束事は `bootstrap` が返す案内へ移した（内容は削っていない）。ツール名と引数の形は不変（[#513](https://github.com/zyuuryuu/slidecraft/issues/513)・[#521](https://github.com/zyuuryuu/slidecraft/issues/521)）
- **`.mcpb` の導入手順を実機に合わせる** — Windows の Claude Desktop では「設定 → 拡張機能」から導入する案内に直した（[#686](https://github.com/zyuuryuu/slidecraft/issues/686)・[#687](https://github.com/zyuuryuu/slidecraft/issues/687)）
- **AI ドックはスライド未選択のとき、原稿入力からの AI 生成へ案内する**（[#690](https://github.com/zyuuryuu/slidecraft/issues/690)）

### Fixed

- 箇条書きが、プレビューでは収まるのに PowerPoint の書き出しで枠からはみ出す問題を直しました。プレビュー・HTML・PDF・PNG の字下げと段落の間隔を、テンプレートの値（PowerPoint と同じ）で描きます。溢れの指摘・自動分割・AI に伝える「入る項目数」も同じ数え方になります。テンプレートが字下げを決めていないときは、PowerPoint の書き出しで箇条書きに字下げを書き込みます（[#954](https://github.com/zyuuryuu/slidecraft/issues/954)）。
- 表の文字が、プレビュー・HTML・PDF・PNG・AI の確認用画像でテンプレートの書体になっていなかったのを直しました。PowerPoint の出力は変わりません（[#969](https://github.com/zyuuryuu/slidecraft/issues/969)）。
- 表・図・画像だけのスライドで、結論の枠が無いテンプレートだと `Takeaway:` の行が消えていたのを直しました。図表の上に太字の 1 行として出し、重ならないように図表の枠をその分だけ縮めます（[#973](https://github.com/zyuuryuu/slidecraft/issues/973)）。
- Before/After のラベル・出典の行・画像の説明文が、プレビュー・HTML・PDF・PNG・AI の確認用画像でテンプレートの書体になっていなかったのを直しました。あわせて、出典の行の文字色を、最初の枠（Before/After では見出しの白）ではなく、すぐ上の枠に合わせました。白地に白で読めないことがありました（[#976](https://github.com/zyuuryuu/slidecraft/issues/976)）。
- 会社のテンプレートに入っている固定の文字（右下の「Confidential」など）が、プレビュー・HTML・PDF・PNG・AI の確認用画像で途中から欠けることがあったのを直しました。枠に入りきらない文字も PowerPoint と同じように切らずに出し、テンプレートで決めた書体で描きます。PowerPoint の出力は変わりません（[#987](https://github.com/zyuuryuu/slidecraft/issues/987)）。
- 長い文の行が混ざった表が、枠に収まる文字の量でも下へはみ出し、出典の行に重なることがあったのを直しました。長い行に必要な高さを先に取り、残りを短い行に配ります（[#956](https://github.com/zyuuryuu/slidecraft/issues/956)）。
- 画像を 2×2 に並べたとき、上の段の説明文が下の段の画像に隠れていたのを直しました。隠れる場合だけ、画像を枠の中で少し縮めて説明文の場所を空けます（[#955](https://github.com/zyuuryuu/slidecraft/issues/955)）。
- 本文の横などの狭い枠に置いた円グラフの凡例と割合の文字が、約 4pt まで縮んでいたのを直しました。枠に合わせて凡例を円の下か右に組み直し、文字を読める大きさに保ちます（[#957](https://github.com/zyuuryuu/slidecraft/issues/957)）。
- 図の箱の幅ぎりぎりの名前（例「ロードバランサ」）が、プレビューでは 1 行なのに PowerPoint では 2 行に折れていたのを直しました。横向きのレーンの見出しが PowerPoint でだけ細かく折れていたのも、プレビューと同じ折り返しになります（#938）。
- 円グラフの扇に載せる割合（例「60%」）が、水色や黄色など明るい色の扇で読みにくかったのを直しました。いつも白だった文字を、扇の色ごとに白か濃い色の読みやすい方にします。プレビュー・PowerPoint の図形・PowerPoint のグラフ（データの編集ができる形式）で同じ色になります（#923）。
- 円グラフ・タイムライン・ジャーニーを本文の枠に収めるとき、プレビュー・HTML・PDF・AI 用の画像での位置と大きさが PowerPoint と違っていたのを直しました（#930）。
- layout ブロックの英文が、プレビューでも PowerPoint と同じ単語で折り返すようにしました。これまでは文字幅を一律で見積もっていたので、行の切れ目がずれていました。テンプレートの書体（游ゴシック・メイリオ・Arial・Calibri など）ごとの実際の文字幅で測ります。幅を持っていない書体では、これまでの見積もりのままです（#884）。
- layout ブロックの和文で、プレビューの行が「、」「。」や閉じ括弧で始まることがなくなりました。PowerPoint の禁則処理と同じように、前の文字ごと次の行へ送ります。PowerPoint に書き出す段落にも同じ設定を明記するので、会社テンプレートの設定によって折り返しが変わることもありません（#928）。
- 暗い背景のテンプレート（Executive など）で、図やグラフの軸名・凡例・矢印のラベルが背景に溶けて読めなかったのを直しました。図の後ろにある面や背景の実際の色を見て、文字を濃い色か白に決めます。プレビューと PowerPoint で同じ色になります。明るい背景の見た目は変わりません（#874）。
- 明るい背景で、シーケンス図のメッセージや条件文、グループの名前、線種だけを変えた矢印のラベルが薄い灰色で読みにくかったのを直しました。文字の後ろにある色（グループの塗り・図形・スライドの地）を見て、濃い色か明るい色に決めます。線と枠の色、自分で指定した色は変わりません（#925）。
- 図の矢印のラベルが、PowerPoint で 1〜2 文字ずつ折り返したり、線や箱に重なったりしていたのを直しました。ラベルは線の横（横向きの線なら上）に置き、狭いところでは箱・線・グループ名・ほかのラベルを避けた場所を選びます。長いラベルは 2〜3 行に分けます。
- グループ名と図の題の寄せが、プレビュー（中央）と PowerPoint（左）で違っていたのを、左寄せに揃えました。
- クラス図・ER 図の属性やメソッドが、PowerPoint では 1 行につながって出ていたのを、プレビューと同じく 1 項目 1 行にしました。
- 折れ線・棒グラフとレーダーの軸や凡例の文字が、枠に合わせて縮んで読みにくくなることがなくなりました（同梱テンプレートで最小 5.6pt だったものが 8pt 以上になります）。全体を縮める代わりに、枠の大きさに合わせてグラフを並べ直します。凡例は入りきらなければ折り返し、横長の枠のレーダーでは右に置きます。プレビューと PowerPoint で同じように描きます（#918）。
- 図だけのスライドで、図が左の色の帯や題名に重なることがなくなりました。左に帯のあるテンプレート（Pitch・マガジン）で目立っていた問題です。図が本文の枠からはみ出すときだけ、枠の中へ移し、必要なら縮めます（拡大はしません）。枠に収まっている図の位置と大きさは変わりません。プレビューと PowerPoint で同じ位置に描きます（#917）。
- 配布版の MCP（アプリ同梱・`.mcpb`）が返すスライドの画像と HTML（`get_slide_image`・`get_deck_image`・`get_slide_html`・`get_deck_html`）で、日本語が OS のフォントで描かれ、HTML 書き出しと字形や折り返しが違うことがあったのを直しました。Noto のフォントを MCP サーバの隣に同梱し、起動した場所によらずページが描く文字だけを埋め込みます。配布ファイルは圧縮後で約 14MB 大きくなります（#904）。
- リポジトリから起動した MCP（フォントを `public/fonts` から読める環境）で、日本語を含むスライドの `get_slide_html`・`get_deck_html` の応答が約 12.8MB になり、MCP 公式 SDK を使う AI アプリとの接続が切れていたのを直しました。埋め込むフォントをそのページが描く文字だけに絞り、日本語 1 枚の応答は 110〜170KB 程度になります（太さはこれまでどおり全段階を 1 つのフォントで持ちます）（#833）。
- 配布版の MCP（アプリ同梱・`.mcpb`）で、スライドの画像と HTML を返すツール（`get_slide_image`・`get_deck_image`・`get_slide_html`・`get_deck_html`）が「React is not defined」で必ず失敗していたのを直しました。MCP のビルドが JSX を古い方式で変換していたためで、v0.5.0 の配布版も同じ状態だった可能性が高いです。ビルドした `cli.cjs` を実際に起動して描画させるテストを足しました（[#819](https://github.com/zyuuryuu/slidecraft/issues/819)）
- 表のヘッダー行が、どのテンプレートでも紺で塗られていたのを直しました。テンプレートのテーマのアクセント色で塗り、文字は読みやすい方（白か本文色）を選びます。PowerPoint ではテーマの色として書くので、テーマを替えると追従します（#869）。
- プレビューの表が、PowerPoint の出力より縦に小さく描かれていたのを直しました。PowerPoint では表が枠の高さいっぱいに広がるのに、プレビューでは文字の高さだけの小さな表になっていました。行の高さを出力と揃え、行が枠からはみ出すときもプレビューで隠さず表示します。
- **本文が実際に入る枠に収まらないときに警告する** — 締めのスライドの箇条書きが 1 行分の見出し枠に入り、2 行目以降が欠けても診断が出ていなかった。本文が入る枠の大きさで判定する診断 `body-box-overflow`（warn）を足した。技術報告・マガジン・配布資料で実際に欠けていた締めのスライドは、テンプレートの作り直しで直っている（[#820](https://github.com/zyuuryuu/slidecraft/issues/820)）
- 本文の横に置いた KPI のカードとレーダー図が、プレビューではスライド全幅に、PowerPoint では右の列に描かれていたのを、PowerPoint と同じ位置と大きさに揃えました（#885）。KPI のカードは列の幅に合わせて並べ直し、数値を読める大きさで描きます（PR #893）。
- 「サンプルを見る」で、2 枚のはずの見本が 1 枚になり、見出しの記号「#」が文字のまま出ていたのを直しました（#826）。
- テンプレート作成の AI への依頼欄で、macOS で日本語の変換を確定する Enter を押すと送信されることがあったのを直しました。
- MCP の `set_slide_markdown` で本文だけを直したときに、そのスライドの表やコードが消えることがなくなりました。書式の壊れた図は適用せずに断ります（#220）。
- **生成テンプレ（Midnight 等）で入れ子箇条が本文より大きく描かれる問題を修正** — master の本文スタイルが lvl1 しか持たず、lvl2 以降が PowerPoint 既定の 18pt に戻っていた（本文 14pt）。lvl2〜5 をプレビューと同じ段階縮小（1 段 ×0.88・下限 60%）で書き、本文サイズを変えた枠には枠自身の lvl1 から導いた値を書く。規則は `nested-level-font.ts` の 1 か所で、writer とプレビューが共有する。第三者テンプレの取り込みは不変。字下げと行頭の記号も段ごとに書く（[#577](https://github.com/zyuuryuu/slidecraft/issues/577)・[#574](https://github.com/zyuuryuu/slidecraft/issues/574)）
- **明朝テンプレの HTML 書き出し・`get_slide_image` で、ゴシックの埋め込みフォントだけが入る問題** — マスターの書体はテーマ参照（`+mj-lt` 等）のまま保持されるが、書き出しと MCP の画像化はそれを解決せずに書体分類していたため常にゴシック扱いだった（プレビューは解決済み＝明朝）。分類の入口を 1 関数（`cjkClassForStyle`：テーマ解決→分類）にまとめ、プレビュー・HTML 書き出し・画像化の 3 経路が同じ関数を呼ぶ。マガジン型（見出し＝Yu Mincho）で明朝（Noto Serif CJK JP）のサブセットも埋め込まれる。ゴシックのテンプレの出力は従来と同一（[#573](https://github.com/zyuuryuu/slidecraft/issues/573)）
- **最背面（`behind=1`）画像をプレビュー上で直接ドラッグ移動・リサイズできるようにした** — これまで枠線と角ハンドルが本文の下に隠れて掴めず、フォームの数値入力でしか動かせなかった。画像は最背面のまま、編集用の枠線＋角ハンドルだけを最前面に描く。座標計算は前面画像と同じ経路で、結果は Markdown の `{x,y,w,h}` に書き戻る。PPTX / HTML 出力は不変（[#122](https://github.com/zyuuryuu/slidecraft/issues/122)）
- **Re-make（テーマだけ抽出して自前レイアウトに乗せる取り込み）で、暗い表紙に明背景用の濃色ロゴが載り見えなくなる問題** — ロゴを「最頻出の 1 枚」でなく背景ごとの変種（暗背景に載っていた画像／明背景に載っていた画像）で選び、表紙・章扉・締めには暗背景用（白抜き等）を載せる。明暗の判定はパレット抽出と同じ関数。ロゴが 1 種類だけのテンプレの出力は従来と同一（[#118](https://github.com/zyuuryuu/slidecraft/issues/118)）
- **マガジン型テンプレで表スライドに高さ 0.9in の本文枠（`02_ステートメント`）が自動選択され、表が必ずはみ出す問題** — 自動レイアウト選択が表の大きさを見ていなかった（`02_ステートメント` と `08_目次` が同点で、ファイル順で前の 02 が選ばれていた）。表が推定で溢れる枠のレイアウトの優先度を下げる。判定は `table-overflow` 警告と同じ関数（第 2 の見積りなし）で、どの候補でも溢れる表・表のないスライドの選択は不変（[#444](https://github.com/zyuuryuu/slidecraft/issues/444)）
- **未束縛の内容（どの枠にも入らず出力時に消える内容）を取り込み結果バーに強警告で表示し、診断メッセージで「どの内容か」を名指す** — マスター取り込み後、現在のデッキに適用テンプレのどの枠にも入らない内容があれば、取り込み結果バーに「未束縛の内容があるスライド N 枚」を出し、「詳細」でスライド番号つきに列挙する（データは既存の `unbound-content` 診断そのもの）。`unbound-content` の汎用メッセージは件数に加えて先頭テキスト（20 字で省略）を含むようになった（GUI の課題パネル・MCP `get_deck_issues` 共通）。束縛結果・他の診断・PPTX 出力は不変（[#97](https://github.com/zyuuryuu/slidecraft/issues/97)）
- **`.scft` を開くとき、ファイル形式の version を確認せず黙って開いていた問題** — `meta.json.version` がこのアプリより新しいファイルは「新しいバージョンで作成されています・アプリを更新してください」と明示して拒否する（エラーコード `PROJECT_VERSION_TOO_NEW`）。古い version は移行表（`PROJECT_MIGRATIONS`）で変換し、移行手段が無ければ `PROJECT_VERSION_UNSUPPORTED` で明示して拒否する。現行 version のファイルと meta.json が壊れている／無いファイルの開き方は従来どおり（[#121](https://github.com/zyuuryuu/slidecraft/issues/121)）
- **Linux の `.deb`/`.rpm` が同梱 Node を `/usr/bin/node` に置き、system の `nodejs` パッケージと衝突する問題** — `/usr/bin/node` は distro の `nodejs` パッケージ（NodeSource 版も）の持ち物なので、system Node のあるマシンで dpkg/rpm がインストールを拒否し得た。Linux だけ同梱 Node を **`/usr/bin/slidecraft-node`** として同梱し、`/usr/bin/slidecraft-mcp` ランチャと GUI（協働ホスト）もそれを使う。macOS / Windows の同梱 Node の名前は不変。v0.5.0 の `/usr/bin/node` を直接登録していた場合は `slidecraft-mcp` の 1 行登録に切り替えてください。CI の Linux smoke は `.deb`/AppImage に `usr/bin/node` が無いことも検査する（[#527](https://github.com/zyuuryuu/slidecraft/issues/527)・ADR-0022）
- **Claude Code（2.1.318 以降）から MCP サーバに接続できないことがある問題** — 初期化前に送られる版の問い合わせ（`server/discover`）に応答していなかった。初期化前でも即座に応答する（[#518](https://github.com/zyuuryuu/slidecraft/issues/518)）
- **書き出した図の文字がテンプレートに関係なく Georgia／Calibri になり、日本語の書体も入らない問題** — 図の書体をテンプレートのテーマから決め、日本語用の書体（`<a:ea>`）を書く。プレビュー・HTML・MCP の画像も同じ規則（[#605](https://github.com/zyuuryuu/slidecraft/issues/605)・[#532](https://github.com/zyuuryuu/slidecraft/issues/532)）
- **出荷テンプレート 3 種で PowerPoint が修復ダイアログを出し得る問題** — 段落スタイルの並びを規格の順に直した（[#604](https://github.com/zyuuryuu/slidecraft/issues/604)）
- **KPI の表示** — 値の枠と説明行に箇条記号「•」が出ていた問題、4 マスの KPI で値が強調されない問題、Pitch で KPI 3 つが 2×2 の格子に置かれ右下が空く問題を修正（[#638](https://github.com/zyuuryuu/slidecraft/issues/638)・[#645](https://github.com/zyuuryuu/slidecraft/issues/645)・[#695](https://github.com/zyuuryuu/slidecraft/issues/695)・[#719](https://github.com/zyuuryuu/slidecraft/issues/719)）
- **章扉（`<!-- section -->`）が章一覧の無いテンプレートで本文レイアウトに落ちる問題** — 章一覧のレイアウトを持つテンプレートだけでその固定を使い、技術報告・公文書・マガジンでは章扉レイアウトに置く（[#637](https://github.com/zyuuryuu/slidecraft/issues/637)）
- **マガジン型テンプレートで汎用の本文に 2 行枠のステートメントが選ばれ、自動分割や図とタイトルの重なりが起きる問題** — 汎用の本文レイアウトを追加（[#589](https://github.com/zyuuryuu/slidecraft/issues/589)）
- **複数行の HTML コメントが本文に描かれる・コメント内の `---` でスライドが分かれる問題**（[#588](https://github.com/zyuuryuu/slidecraft/issues/588)・[#591](https://github.com/zyuuryuu/slidecraft/issues/591)）
- **テンプレート無しで保存し直すと、2 列スライドの `<!-- col -->` が消える問題**（[#747](https://github.com/zyuuryuu/slidecraft/issues/747)）
- **ビジュアルが 1 つのスライドで置き場が無いと、描かれないのに何も知らせない問題** — `figure-dropped` を出す（[#666](https://github.com/zyuuryuu/slidecraft/issues/666)）
- **協働中、GUI 側の保存処理がホストのデッキの「未保存」表示を消してしまう問題**（[#633](https://github.com/zyuuryuu/slidecraft/issues/633)）
- **AI 編集の候補比較（Best-of-N）で、拒否された返答が上位に並ぶ問題** — 本文を変えずに拒否された候補は最下位近くに並べる（[#777](https://github.com/zyuuryuu/slidecraft/issues/777)）

### Security

- **依存の更新** — npm の本番依存の high／critical 勧告を解消（`npm audit fix`・overrides で minimatch／tmp を更新）。Tauri 2.13 系（npm パッケージと Rust crate を揃えた）、Anthropic SDK 1.5（`Authorization: Bearer`）、OpenAI SDK 7、harfbuzzjs 1.6、vitest 5 ほか dependabot の更新を取り込んだ（[#697](https://github.com/zyuuryuu/slidecraft/issues/697)・[#785](https://github.com/zyuuryuu/slidecraft/issues/785)・[#218](https://github.com/zyuuryuu/slidecraft/issues/218)）
- **es-toolkit 1.54.0・hono 4.13.27 へ更新** — 図の描画（Mermaid）と MCP が使う部品の脆弱性を解消（es-toolkit は high・GHSA-mc5p-3gj7-h877、hono は low・GHSA-fchq-xxfc-3c5m。PR #935）

## [0.5.0] - 2026-10-06

早期版（0.x）のマイナー版。**Markdown 語彙の大幅拡張**（インライン書式・番号付きリスト・フィールド行 3 種・比較/Before-After・カードアイコン・現在ステップ強調）、**「黙って消える」挙動の一掃**（never-silent 診断の面展開）、**プレビュー忠実度（WYSIWYG）の底上げ**、**MCP のコールド 1 発読み（bootstrap）とプロファイル別登録**、リリース工程のセーフティが中心。

### Added

- **インライン書式**: `` `code` `` / `[リンク](url)` / `~~取消線~~` が PPTX・プレビュー両方で実書式に（表セル内も同じ 1 パーサ）（[#393](https://github.com/zyuuryuu/slidecraft/issues/393)/[#395](https://github.com/zyuuryuu/slidecraft/issues/395)・PR #420）
- **番号付きリスト `1.`** を ordered bullet として解釈し `buAutoNum` で出力。serializer は連番へ正規化（[#394](https://github.com/zyuuryuu/slidecraft/issues/394)・PR #450）
- **フィールド行 3 種**: `Takeaway:`（結論帯）/ `Source:`（出典行）（[#397](https://github.com/zyuuryuu/slidecraft/issues/397)/[#398](https://github.com/zyuuryuu/slidecraft/issues/398)・PR #421）、`Kicker:`（タイトル上のカテゴリ行）（[#404](https://github.com/zyuuryuu/slidecraft/issues/404)・PR #448）— 1 行書くだけで専用枠を持つレイアウトが自動選択される
- **内蔵テンプレ（Midnight）に `+1Kicker` 変種レイアウトを追加** — `Kicker:` が既定テンプレでそのまま描画される（[#447](https://github.com/zyuuryuu/slidecraft/issues/447)・PR #472）
- **比較スライド `<!-- compare -->`・Before/After `<!-- before -->`/`<!-- after -->`**（方向矢印・役割ラベル付き）（[#396](https://github.com/zyuuryuu/slidecraft/issues/396)/[#402](https://github.com/zyuuryuu/slidecraft/issues/402)・PR #442）
- **カード見出しアイコン `:name:`＋現在ステップ強調 `<!-- step * -->`**（[#400](https://github.com/zyuuryuu/slidecraft/issues/400)/[#401](https://github.com/zyuuryuu/slidecraft/issues/401)・PR #440）
- **画像 alt → キャプション＋代替テキスト**（PPTX の `descr` 込み・アクセシビリティ）（[#399](https://github.com/zyuuryuu/slidecraft/issues/399)・PR #418)
- **MCP `bootstrap` ツール** — セッション開始時のコールド読み（authoring guide・図タイプ・テンプレ能力・テンプレ一覧ほか）を 1 往復に統合。旧 6 ツールは入出力不変で存続（[#464](https://github.com/zyuuryuu/slidecraft/issues/464)・PR #471・[ADR-0037](docs/adr/0037-mcp-surface-realignment.md)）
- **MCP `--root/templates/` テンプレ discovery** — GUI 非依存の stdio 単独クライアント（Cursor・Claude Code CLI）が、組み込みプリセットだけでなくユーザー自身の `.pptx`/`.potx` テンプレを `list_templates`/`use_template` で扱えるように。`--root` 起動時に `<root>/templates/` を規約ディレクトリとしてスキャン（拡張子 allowlist・symlink 非追従・traversal 拒否）。空/未指定は never-silent に案内（[#332](https://github.com/zyuuryuu/slidecraft/issues/332)・PR #330・[ADR-0036](docs/adr/0036-scope-template-discovery.md)）
- **AI のライブ編集への自動追随** — 協働（MCP）で AI がデッキを変更すると、GUI が先頭の変更スライドへジャンプし約 1.5 秒ハイライトする（`deckChanged` に `changedIndices`/`origin` を非破壊追加）。人間自身の編集・GUI 発の変更・編集直後は発火せず、協働パネルでオン/オフ（localStorage 永続）（[#407](https://github.com/zyuuryuu/slidecraft/issues/407)・PR #411）
- **長タイトルの枠溢れ警告 `title-overflow`**（診断のみ）（[#437](https://github.com/zyuuryuu/slidecraft/issues/437) 案a・PR #459）

### Fixed

- **「黙って消える」を通知へ**: 本文＋表/コード共存時の本文消失・図 2 つ目の黙殺（[#390](https://github.com/zyuuryuu/slidecraft/issues/390)/[#391](https://github.com/zyuuryuu/slidecraft/issues/391)・PR #413）、区切り前本文の黙殺（[#451](https://github.com/zyuuryuu/slidecraft/issues/451)・PR #456）、col 経路の表上書き・表と図の衝突・長い表の下端溢れの warn/notice 化（[#412](https://github.com/zyuuryuu/slidecraft/issues/412)/[#434](https://github.com/zyuuryuu/slidecraft/issues/434)/[#436](https://github.com/zyuuryuu/slidecraft/issues/436)・PR #438）
- **テンプレ実名 pin の表紙が content 扱いになる問題** — title 名前空間判定を catalog の role 対応に（[#453](https://github.com/zyuuryuu/slidecraft/issues/453)・PR #458）
- **未知のレイアウト pin の解決を export と同一経路に統一**＋warn `unknown-layout-pin`（[#435](https://github.com/zyuuryuu/slidecraft/issues/435)・PR #452）
- **GUI の診断パネルに未束縛コンテンツ系警告（unbound-content）が出ない問題**（[#419](https://github.com/zyuuryuu/slidecraft/issues/419)・PR #459）
- **図スライドの shape id 重複**（PowerPoint の修復ダイアログの原因）（[#441](https://github.com/zyuuryuu/slidecraft/issues/441)・PR #460）
- **同梱 3 テンプレのネスト箇条書きサイズ逆転**（子が親より大きい）（[#449](https://github.com/zyuuryuu/slidecraft/issues/449)・PR #460）
- **本文併置の mermaid シーケンス図の文字が極小化する問題** — 本文（箇条書き）と同一スライドに置いたシーケンス図の全テキストが実測 ~4pt（実機では 1pt）に潰れていたのを、region fit 時にレイアウト定数（列間・行間・余白）を圧縮してフォントを大きく残す方式で根治（メッセージラベル 4.0→6.6pt・参加者名 4.9→8.1pt）。solo（region なし）は算術温存で byte-identical（[#388](https://github.com/zyuuryuu/slidecraft/issues/388)・PR #389）
- **プレビュー忠実度**: Midnight の装飾パネル 68 枚がプレビューに出ない・ar 無し画像の引き伸ばし乖離（[#416](https://github.com/zyuuryuu/slidecraft/issues/416)/[#417](https://github.com/zyuuryuu/slidecraft/issues/417)・PR #439）、表セル余白のプレビュー/PPTX 一致（[#443](https://github.com/zyuuryuu/slidecraft/issues/443)・PR #456）
- **e2e スイート復旧**（約 2 ヶ月続いた silent cancel を根治）（[#334](https://github.com/zyuuryuu/slidecraft/issues/334)・PR #415）

### Security

- **npm 間接依存 6 件の脆弱性を解消**（dompurify XSS・ip-address SSRF・brace-expansion DoS・proxy-addr critical IP spoofing・source-map-js DoS・vue XSS）＋ **rustls 0.23.45**（PR #467/#468）。残は katex（low 2 件・mermaid 12 major 連動のため据え置き #431）
- **Tauri を cargo↔npm 同 minor（2.12 系）へ整列して更新**（PR #467）
- **vite `8.3.5`・hono `4.13.13` へ更新**（PR #494・リリース準備後に公開された advisory を解消）— vite high は dev サーバの cross-origin script 実行・`server.fs.allow` 外ファイル露出等（GHSA-9jrq-w75r-8gcw ほか）で**出荷される app バンドルには vite 自体が含まれない**が、`npm audit --omit=dev --audit-level=high` の CI ゲートを緑に戻すため bump。hono moderate は `serveStatic` のパス二重デコードによる middleware バイパス（GHSA-5r4p-p66f-jhc7）。残は katex（low 2 件・mermaid 12 major 連動のため据え置き #431）

### Changed

- **MCP のプロファイル別登録** — solo（stdio 単独）セッションには collab 専用 4 ツール（doc 切替 3 本＋register_templates）を見せない。ツール自体は削除せず、どのプロファイルでも入出力不変（[#465](https://github.com/zyuuryuu/slidecraft/issues/465)・PR #474・ADR-0037 D2）
- **Homebrew cask の sha256↔version 照合を CI 化**（`verify-cask`・packaging 変更時のみ・stale は never-silent に赤）（[#287](https://github.com/zyuuryuu/slidecraft/issues/287)・PR #459）。`version:set` 後〜publish 前の赤は正常シグナル（RELEASING 参照）
- **MCP サーフェス再設計の原理を [ADR-0037](docs/adr/0037-mcp-surface-realignment.md) として確定**（用途の主従・ループ温度・md-DSL 優先・削除は証拠つき）＋ 38 ツールの敵対的監査（[#466](https://github.com/zyuuryuu/slidecraft/issues/466)・PR #470）

## [0.4.1] - 2026-07-23

早期版（0.x）のパッチ。**MCP の大きなデータをファイルで授受**（`--root`）、**単独モードでの組み込みテンプレ利用**、表紙まわりの描画修正、Windows での `npm install` 失敗の修正、依存の脆弱性更新が中心。

### Added

- **MCP のバルクデータをファイルシステム経由で授受（`slidecraft serve --root <dir>`）**（[ADR-0035](docs/adr/0035-mcp-bulk-data-exchange.md)・#299・PR #304/#306）— テンプレ `.pptx` や生成物のような大きな入出力を base64 で往復させず、`--root` で明示的に許可したディレクトリ配下の**ファイルパス**で受け渡せる。入力・出力とも `--root` 配下にスコープし、外へのアクセスは never-silent に拒否。
- **単独（solo）モードでも組み込みテンプレートを列挙・利用できる**（[#298](https://github.com/zyuuryuu/slidecraft/issues/298)・PR #300）— GUI 非稼働の単独 MCP でも `list_templates` / `use_template` が組み込みプリセットにフォールバックする。

### Fixed

- **章名フッタが表紙スライドの本文枠へ誤注入される不具合**（[#292](https://github.com/zyuuryuu/slidecraft/issues/292)）— 組み込みレイアウトの idx-12 body 枠に章名フッタが入り込むのを防止。
- **組み込みレイアウトの idx 10/11/12 に明示ロールを付与し、`idx`-META 規約の誤爆を根治**（PR #296）— テンプレ由来でない枠が meta 扱いされる問題を解消。
- **MCP のファイル出力を絶対 `file://` URI で返す**（scoped-fs 出力・PR #305）— bare-root ではなく絶対パスにし、呼び出し側が確実に開ける。
- **MCP 登録手順を stdio コマンド正面に**（`CollabPanel`・PR #302）— 起動ごとに port/token が変わる HTTP 直結を上級者向けの折りたたみへ降格し、既定を stdio 1 本に。
- **Windows で `npm install` が code 1 で失敗する不具合**（[#272](https://github.com/zyuuryuu/slidecraft/issues/272)・PR #318）— POSIX シェル前提の `prepare` スクリプトを OS 非依存の Node スクリプトへ置換。
- **リリースノート生成の堅牢化** — CHANGELOG の相対リンクをリリース本文用に絶対 URL 化（[#289](https://github.com/zyuuryuu/slidecraft/issues/289)・PR #308）、CHANGELOG 節欠落時の never-silent fail が Windows ランナーだけ効かない問題を根本修正（[#316](https://github.com/zyuuryuu/slidecraft/issues/316)・PR #319）。

### Security

- **fast-uri を 3.1.4 に更新**（PR #314）— host confusion（GHSA-4c8g-83qw-93j6 / GHSA-v2hh-gcrm-f6hx, high）。`@modelcontextprotocol/sdk → ajv` 経由の推移的依存。
- **dompurify を 3.4.12 に更新**（PR #313）— `CUSTOM_ELEMENT_HANDLING` バイパス（GHSA-c2j3-45gr-mqc4, moderate）。HTML 書き出しのサニタイズに同梱。

### Changed

- **実ブラウザ・ラスタライズの CI テストを必須 `test` ジョブから外し、非必須の `browser-smoke` ジョブへ分離**（[#281](https://github.com/zyuuryuu/slidecraft/issues/281)・PR #312）— Chrome 描画の非決定タイムアウトが必須ゲートをランダムに落とすのを解消（利用者影響なし・開発/CI の安定化）。

## [0.4.0] - 2026-07-20

早期版（0.x）。**AI 協働（MCP）の視覚レビューと単一エンドポイント化**、**既存コンテンツからの便利スライド生成**、**Mermaid 図の大幅拡張**、**CJK フォント埋め込み**、**リリース成果物の完全性シグナル**が目玉のマイナー版。（**v0.3.0 は公開を取り止め、その存続機能も本版に含む** — AI 非決定 Re-make は下記のとおり撤去済み。）

### Added

**AI 協働（MCP）**

- **スライドの見た目を画像で確認できる `get_slide_image`**（[#109](https://github.com/zyuuryuu/slidecraft/issues/109)・PR #239）— 上流 AI が「自分の編集でレイアウトが崩れていないか」を実際の描画（PNG）で確認できるツール。撮る対象は preview / HTML 書き出しと同一の共有描画（第2の描画経路を作らない＝WYSIWYG 単一源）。ラスタ化はマシンにある **Chrome / Edge だけ**を使い、ブラウザの**同梱・自動ダウンロードはしない**（陳腐化＝穴の開いたブラウザを配らないため）。未検出は never-silent（`browser-not-found`）で案内。使い捨てプロファイル・ネット遮断・ページ CSP で JS ゼロ。任意機能＝ブラウザ無しでも著作/出力は成立。
- **ブラウザ無しでも見た目を確認できる `get_slide_html`**（[#242](https://github.com/zyuuryuu/slidecraft/issues/242)・PR #252）— `get_slide_image` と同じ共有描画を **HTML 文字列**で返すツール（script ゼロ・フォント埋め込み済）。CI などブラウザ未導入環境でも呼び出し側の任意手段でラスタ化できる。
- **MCP の接続がコマンド1つに（adaptive front）**（[ADR-0033](docs/adr/0033-mcp-single-control-plane.md)・#222/#224）— エージェントに登録するのは `slidecraft serve` の1つだけ。GUI 稼働中は自動で相乗り（forward）、無ければ単独（solo）で動く。**管制（deck 権威＋undo）を1つに統一**し、単独モードでも**サーバ側 `undo`/`redo`** が効くように。
- **MCP の細かな改善** — スライド分割後の旧→新 index 対応表 `indexMap`（[#243](https://github.com/zyuuryuu/slidecraft/issues/243)・PR #249）、`get_authoring_guide` の `activeReviewRules`（レビュー規則を編集前に一覧提示・[#244](https://github.com/zyuuryuu/slidecraft/issues/244)・PR #253）、成否判定の明文化＋`isOk` helper（[#246](https://github.com/zyuuryuu/slidecraft/issues/246)・PR #250）。
- **MCP クライアント別セットアップ手順**（[#283](https://github.com/zyuuryuu/slidecraft/pull/283)）— Claude Code / Claude Desktop / Cursor / GitHub Copilot（VS Code）の登録レシピと、「HTTP エンドポイント直登録はアンチパターン（port/token が起動ごとに変わる）→ stdio コマンド1本に寄せる」勘所をユーザガイドに追記。

**便利スライドの生成・章立て**

- **便利スライドの生成メニュー（目次 live/static）**（[ADR-0034](docs/adr/0034-convenience-slide-generation.md)・[#277](https://github.com/zyuuryuu/slidecraft/issues/277)・PR #280）— スライド一覧の ✨ から、既存の章立てをもとに**目次**を生成して挿入。「自動更新（章に追随・直接編集不可）」と「固定（普通に編集できる・"作り直す"で再生成）」を選べる。特殊記法（`<!-- toc -->`）の手書きは不要に（後方互換で読み続ける）。
- **目次見出しの言語自動切替**（[#184](https://github.com/zyuuryuu/slidecraft/issues/184)・PR #234）— 章タイトルが英語だけのデッキでは目次見出しが自動で "Table of Contents" に（日本語を含めば「目次」）。
- **スピーカーノート `<!-- note -->` ＋ 章タグ `<!-- section -->` ＋ 導出目次 `<!-- toc -->`**（[ADR-0032](docs/adr/0032-authoring-notes-and-sections.md)・#150/#151）— 「スライドは疎に・詳細はノートへ」を可能にし、章番号・目次・章扉再掲・フッタ章名を単一関数から毎回導出（本文との乖離が構造的に起きない）。

**図（Mermaid / ネイティブ）**

- **Mermaid 図の対応拡張** — フローチャートの太矢印 `==>`・可変長 `--->`・丸/バツ端点 `--o`/`--x`・双方向 `<-->`（[#255](https://github.com/zyuuryuu/slidecraft/issues/255)・PR #264）、クラス図の generics `List~T~`・`<<interface>>` stereotype 保持（[#256](https://github.com/zyuuryuu/slidecraft/issues/256)・PR #263）、ノード形状 **stadium `([ ])`・subroutine `[[ ]]`・parallelogram `[/ /]`・cylinder `[( )]`**（従来は四角に潰れていた・[#269](https://github.com/zyuuryuu/slidecraft/issues/269)・PR #271）、**シーケンス図の注釈 `Note over`/`Note left of`/`Note right of`**（従来は無視・[#270](https://github.com/zyuuryuu/slidecraft/issues/270)・PR #273）を正しく解釈・描画。
- **CJK フォントの実行時サブセット化＋HTML への `@font-face` 埋め込み**（[#115](https://github.com/zyuuryuu/slidecraft/issues/115)・#192/#193/#194）— デッキの実使用文字だけの Noto Sans/Serif JP サブセットを生成して HTML に埋め込み、環境にフォントが無くても CJK が文字化けしない（CJK 無しデッキは埋め込みスキップ＝サイズ増ゼロ）。

**取り込み・テンプレート**

- **faithful Re-make（デザインを保持して取り込む）**（[ADR-0027](docs/adr/0027-remake-source-visual-preservation.md)）— テンプレートの装飾・背景・レイアウトをそのまま保持し、フォントだけ整えて取り込む新モード。日本語（EA）ブランドフォントも保持。
- **マスター取り込みの透明化（進捗＋結果＋ミニプレビュー）** — 取り込み時に進捗バー、完了後に結果要約バーを表示。「詳細」で各レイアウトのミニプレビュー（実描画＝WYSIWYG）・抽出テーマ（フォント/配色/ロゴ）・修復件数・健全性の指摘を確認できる。

**オーサリング・編集**

- **表と本文の共存＋列内 GFM テーブルのネイティブ保持**（#100/#101・PR #207）、**グループセル内 `## 見出し` 表示**（[#102](https://github.com/zyuuryuu/slidecraft/issues/102)・PR #209）、**ネスト箇条書き（3段）**（[#103](https://github.com/zyuuryuu/slidecraft/issues/103)・PR #202）。
- **スライドの句読点に警告** — 句読点はスライドで読みにくいため、レビューで読点「、」は強い警告・句点「。」は軽い注意を表示（「✨直す」で AI が整形）。
- **非ディレクティブ HTML コメントの本文混入を解消＋変換レポートの完成**（#147/#148/#165）— レビュー注記・TODO を md に残したまま変換できるように。無言で起きていた drop を `get_deck_issues` に計上。

**UX**

- **初回起動オンボーディング**（[#259](https://github.com/zyuuryuu/slidecraft/issues/259)・PR #265）— 初回に最小の起点パネル（新規／`.pptx` を開く／サンプル＋簡単な手順とドキュメント導線）を表示。「次回以降表示しない」でスキップ。
- **「新版あり」通知バナー**（[ADR-0021](docs/adr/0021-auto-update-strategy.md)・[#113](https://github.com/zyuuryuu/slidecraft/issues/113)・PR #236）— 公開リリースが現行版より新しいとき dismissible バナーで通知（**通知のみ・自動更新や署名は伴わない**）。CSP `connect-src` に `api.github.com` のみ追加。

### Changed

- **macOS の公式ビルドは Apple Silicon（arm64）のみに**（[#112](https://github.com/zyuuryuu/slidecraft/issues/112)）— Intel Mac 向けインストーラの提供を終了（Intel はソースからのビルドで利用）。Windows・Linux は従来どおり。
- **レイアウト選出エンジンの gate 付き強化（Tier1/2）**（[ADR-0025](docs/adr/0025-placeholder-role-resolution.md)・v0.3.0 由来）— スライドの中身に合ったレイアウトが選ばれやすく（単純な箇条書きが不必要に段組へ割り当てられる問題を是正・degrade 末尾を適性ベースに）。健全テンプレは byte-identical。
- **README を英語既定に**（[#260](https://github.com/zyuuryuu/slidecraft/issues/260)）— トップの `README.md` を英語に、日本語は `README.ja.md` に（相互リンクあり）。
- **リリース成果物の完全性シグナル**（#257/#258・PR #266）— 各リリースに `SHA256SUMS`・ビルド来歴の証明（`attest-build-provenance`）・SBOM（CycloneDX）を添付（**コード署名は行わない**）。リリースノートは CHANGELOG の当該タグ節から自動生成。

### Removed

- **AI 非決定 Re-make（試験・v0.3.0 で新設）を撤去**（[ADR-0028](docs/adr/0028-retire-ai-remake-option-c.md)）— 入力レイアウトを標準レイアウトへ「写像」する試験機能は、faithful Re-make（保つ）＋決定論 Re-make（作り直す）が明確な代替となり削除。v0.3.0 が公開されなかったためユーザには未到達。取り込みは「忠実 Import／faithful Re-make／決定論 Re-make」に整理。

### Fixed

- **図の重なりを修正（横向きレイアウト）**（#104/#229・PR #237）— 横方向（LR/RL）で高さの違うノード（クラス図・状態図・ひし形など）が同じ段で重なることがあった問題を修正。縦向き・均一高の図は座標バイト不変。
- **グループの反転（鏡像）指定がプレビュー/HTML で正しく反転**（[#241](https://github.com/zyuuryuu/slidecraft/issues/241)・PR #248）。PPTX 出力は不変。
- **同梱テンプレ「Midnight Executive」で白タイトルが不可視だった不具合**（[#274](https://github.com/zyuuryuu/slidecraft/issues/274)・PR #278）— 19 レイアウトに正しい暗色下地（`TitleBackdrop`）を補って修正（回帰テスト付き）。
- **スライド一覧のサムネイルと右プレビューの表示一致**（[#275](https://github.com/zyuuryuu/slidecraft/issues/275)・PR #279/#280）— 目次・章扉再掲が左サムネイルで空/素に見えていた不一致を、表示用 materialize を1本化して解消。一覧＝プレビュー＝書き出しが一致。
- **先頭に置いた章扉の表紙誤解決**（[#195](https://github.com/zyuuryuu/slidecraft/issues/195)・PR #199）、**closing スライドの本文落ち**（[#153](https://github.com/zyuuryuu/slidecraft/issues/153)・PR #175）、**CRLF 入力での layout pin 無効化**（[#164](https://github.com/zyuuryuu/slidecraft/issues/164)・PR #187）、**複数ドキュメント切替時の snapshot 損失**（[#160](https://github.com/zyuuryuu/slidecraft/issues/160)・PR #173）を修正。

## [0.3.0] - 2026-07-08

早期版（0.x）。**AI による非決定 Re-make**（スライドマスターの第3の取り込み口）を新設し、レイアウト選出エンジンを gate 付きで強化したマイナー版。

### Added

- **AI 非決定 Re-make（第3の取り込み口「AI で作り直す」）**（[ADR-0026](docs/adr/0026-ai-remake.md)）— 乱雑な第三者マスターを、AI が各レイアウトを整った標準（canonical）レイアウトへ**写像**して取り込む新モード（忠実 Import／決定論 Re-make に続く3番目の選択肢）。**AI は分類器のみ**（どの標準レイアウトに当てるか＋元レイアウト名の保持）で、幾何・配色・検証・生成はすべて決定論——壊れた/未接続/全ハルシネーション応答は決定論 Re-make へ**フォールバック（現状より悪くならない）**。取り込み時に clean なロールへ揃えるため、実行時のロール推定ズレ（[ADR-0025](docs/adr/0025-placeholder-role-resolution.md)・下記 Tier1/2）を根本予防。**写像根拠（reason）**の提示と、ローカル小モデルの run 間ばらつきを均す **best-of-N**（既定 2・cloud/未接続は 1）を同梱。Ollama 実測（`granite4.1:8b`・`phi4` ほか5モデル×K=3）で valid-JSON 全モデル安定・往復 health=ok を確認。UI は MasterPicker の「✨ AI で作り直す」。

### Changed

- **レイアウト選出エンジンの gate 付き強化（Tier1/2）**（[ADR-0025](docs/adr/0025-placeholder-role-resolution.md) と同哲学）— スライドのロール領域からレイアウトを選ぶ際、幾何裏付けのある gate で誤選択を抑制（単純な箇条書きが複数 body 段組レイアウトへ誤割り当てされる問題を是正・degrade 末尾を適性ベースに）。健全テンプレは不変・ゴールデン安全。

## [0.2.2] - 2026-07-08

早期版（0.x）。バグ修正・セキュリティ強化・Windows コード署名（SignPath）の申請準備が中心のパッチ。

### Fixed

- **名前が「Title」/「タイトル」の placeholder にタイトルが入らない不具合**（[ADR-0025](docs/adr/0025-placeholder-role-resolution.md)）— `type="body"` や idx 0 のプレースホルダでも、名前が Title 系で（かつそのレイアウトに title 枠が無いとき）タイトルを受け取るように。第三者テンプレでタイトルが宙に浮く問題を解消（健全テンプレは不変・gate 付き）。
- **macOS の `brew upgrade` が「already a Binary」で失敗する不具合** — 旧 `slidecraft-mcp` シンボリックリンクを preflight で掃除してから貼り直すよう Homebrew cask を修正。

### Security

- **依存脆弱性を解消**（出荷アプリには非含有）: `vitepress` 1.6.4 → 2.0.0-alpha.18 で脆弱な `vite@5.4.21`（high: `server.fs.deny` bypass ほか）/`esbuild@0.21.5` を依存木から排除（`npm audit` = 0）、Rust の `rand` 0.8.5 → 0.8.6。残る `glib`（medium）は gtk-rs/Tauri スタックに固定のため Tauri 更新待ち。
- **CI に secret-scan（gitleaks）を追加** — 秘密鍵・クレデンシャルが誤って commit された場合に block する多層防御（Windows 署名鍵自体は SignPath の HSM にあり CI には来ない）。

### Docs

- v0.2.0 まで起動時に表示していた全機能デモを [`samples/sample-deck.md`](samples/sample-deck.md) として保全し、スターターガイドから参照。
- **Windows コード署名（[SignPath Foundation](https://signpath.org/)）の申請準備** — コード署名ポリシー・行動規範（CODE_OF_CONDUCT）・SECURITY・CONTRIBUTING・issue/PR テンプレを整備。

## [0.2.1] - 2026-07-07

早期版（0.x）。**UI の日英切替（i18n）と英語ドキュメント**、**`.scft` ファイル関連付け**、**プレビュー/HTML 描画の忠実化**が目玉。

### Added

- **UI の日英切替（i18n）** — 画面右上のトグルで UI 全体を日本語⇄英語に切り替え（react-i18next・選択は記憶）。全コンポーネントに加え、フック/モジュール由来の状態・通知文言（接続ステータス「接続OK」等）まで翻訳済み。
- **英語ドキュメント** — ドキュメントサイトに英語版ユーザーガイドを追加（ナビ右上の言語スイッチャで日⇄英を切替）。README・第三者通知（THIRD-PARTY-NOTICES）も英訳し、GitHub 上で言語リンクを相互往来。
- **`.scft` をアプリに関連付け（ダブルクリックで開く）**（ADR-0024）— プロジェクトファイルを**ダブルクリック / 「プログラムから開く」**で SlideCraft が起動して開く。起動済みなら**新しいタブ**として開き、現在の作業を壊さない。Windows/Linux はウォーム起動（起動中にもう 1 つ開く）も `single-instance` で単一ウィンドウに集約、macOS は Apple の open イベント、Windows/Linux コールドは argv で受ける。
- **AI が Live MCP で作った Deck を GUI の背景タブに出す**（モード b）— 協働接続中に上流 AI が `new_project` で新しいデッキを作ると GUI に**背景タブ**として現れる（表示は切り替えない）。以前はタブが増えず見えなかった。
- **公式ビルトインテンプレートを 4 本に** — 「配布資料 公文書高密度／ビジュアルデッキ マガジン／技術報告 スタンダード水色」を追加（従来の Midnight Executive に加え、起動時に選択可能）。
- **プレビュー/HTML の描画忠実度を向上** — スライドマスター/レイアウトの**背景画像・グラデーション**、**グループ図形**（座標変換）、**custGeom の弧**、テンプレの**図形（楕円・矢印・カスタム幾何）**を描画。共有エンジン由来のため PPTX/プレビュー/HTML が一致。
- **空の状態で起動** — 起動時に読み込んでいた既定サンプル Markdown を廃止し、空から始められるように。

### Changed

- **プロジェクトファイルの拡張子を `.slidecraft` → `.scft` に短縮**（ADR-0024）— 4 文字の慣用的レンジへ。初回リリース直後で野良ファイルが無い今のうちに改名。保存名・ピッカー・起動時オープンは単一定数（`PROJECT_EXT`）を参照。
- 開発ツール `esbuild` を 0.28.1 に更新（devDependency のみ・出荷アプリ / dev サーバには非含有）。

### Fixed

- **空のデッキで「＋ スライド追加」が効かない不具合**を修正（デッキが無い状態でも 1 枚目を作成する）。
- **協働ホストで AI が作った Deck のタブ名が常に「Untitled」になる不具合**を修正（先頭スライドの見出しから命名・B4）。

## [0.2.0] - 2026-07-07

早期版（0.x）。**第三者スライドマスター対応**と、上流 AI 向けの **MCP CLI 同梱**が目玉。

### Added

- **MCP サーバをアプリに同梱**（ADR-0022）— 配布インストーラに自己完結した MCP サーバ（`cli.cjs`）と Node ランタイムを同梱。上流 AI（Claude Code / Cursor / Claude Desktop）から **ソースのビルドもシステム Node も不要**で SlideCraft を駆動できる。macOS は Homebrew cask が `slidecraft-mcp` を PATH に登録（`claude mcp add slidecraft -- slidecraft-mcp`）。Windows/Linux は同梱 node ＋ `cli.cjs` を直接登録（正確なパスはインストール先を要確認・現状未検証）。
- **スライドマスター Re-make（テーマだけ取り込む）**（ADR-0023）— 実マスターの構造を忠実に活かす従来の「取り込み」に加え、**フォント・配色・背景・ロゴだけ抽出して SlideCraft 自前レイアウトで作り直す**第2の取り込み口を追加（両方の口を提供）。第三者マスターの idx/テーマの癖を構造的に回避。ロゴ継承、フラット設計（ヘッダーバー有無）の吸収、コントラスト安全な配色マッピング付き。
- **プレビュー/HTML でスライドマスターのロゴ・図版（`<p:pic>`）を描画** — 従来はレイアウト/マスターの画像をプレビューで落としていたのを data-URI として描画。忠実取り込みでも会社ロゴが見えるように。

### Fixed

- **反転テーマのマスターでプレビュー背景が暗転する不具合を修正** — テーマを反転させたマスター（例: `clrMap bg1→lt1=濃紺`／実マスター背景は `bg2→lt2=白`）で、プレビュー/HTML の背景を `themeColors.bg1` から導いていたため、マスター背景を継承する本文スライドが濃紺で描画され本文が読めなくなっていた（PPTX は白で正しい）。マスターの実際の `<p:bg>` を読むよう修正。
- **素の第三者スライドマスターで本文が入らない不具合を修正**（ADR-0023）— 知財情報を剥がした実テンプレート（本文 placeholder が idx 10 以降）で、SlideCraft 内部の idx-META 規約（idx 10/11/12/15/16 を META とみなす）が本文を誤って META と解釈し、content レイアウトの本文が空になっていた。規約を「自前マスター（canonical ドット名 or 型付き sldNum/dt/ftr メタ）」だけに限定し、素のマスターでは idx 10 以降の body を本文として束縛。プレビュー・PPTX 出力とも追随するように。
- `update-cask.mjs` が arm64-only（sha256 1 行）のテンプレートで失敗する潜在バグを是正（1〜2 行を許容）。

## [0.1.0] - 2026-07-07

初回パブリックリリース（**早期版** — 0.x のため MINOR でも破壊的変更があり得ます）。

### Added

- Markdown/YAML → PPTX 変換（テンプレート placeholder 埋め・native OOXML 生成）
- 視覚エディタ（deck = 単一の真実）＋二段階編集（内容＝Markdown／デザイン＝空間意図→座標）
- 図：ネイティブ **12 種**（` ```diagram `）＋ mermaid 経由の class/state/ER/mindmap・GFM 表・コード・画像（自己完結 data URI）
- スタンダロン HTML 出力／PPTX native-vector export
- 内蔵オフライン AI（llamafile 同梱・環境適応モデルティア）＋AI 編集の採用ゲート
- テンプレ作成・取込・修復（作成モーダルのライブプレビュー／レイアウトサブセット／カスタムレイアウト）
- 協働ホスト（MCP）：上流 AI が Tools で編集し GUI がライブ反映
- 詳細は [docs/shipped.md](docs/shipped.md)、使い方は [ユーザーガイド](docs/user-guide.md)

### Notes

- **macOS**: ad-hoc 署名（未ノータライズ・本ビルドは実機未検証）。初回起動は Finder で右クリック →「開く」、
  または `xattr -dr com.apple.quarantine /Applications/SlideCraft.app`。不具合は Issue で歓迎します。
- 更新は当面**手動**（macOS は将来 Homebrew cask 予定）— [RELEASING.md](RELEASING.md) / [ADR-0021](docs/adr/0021-auto-update-strategy.md)。
