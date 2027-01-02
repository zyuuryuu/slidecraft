# Changelog

このプロジェクトの主要な変更点を記録します。形式は [Keep a Changelog](https://keepachangelog.com/ja/1.1.0/)、
バージョニングは [Semantic Versioning](https://semver.org/lang/ja/) に従います（**0.x 系は早期版＝MINOR でも破壊的変更があり得る**）。

出荷済み機能の網羅的な履歴は [docs/shipped.md](docs/shipped.md)、決定の記録は [docs/adr/](docs/adr/) を参照。

## [Unreleased]

## [0.7.0] - 2027-01-03

早期版（0.x）のマイナー版。**描ける図とグラフの種類**（積み上げ・増減の内訳・散布図・計画の図・2×2 の図・数字が見える表など）、**要素の多い 1 枚の置き方**、**内蔵テンプレート 6 種の仕上げ**、**会社のテンプレートの読み取り**、**PowerPoint で開いたときの見え方**、**複数の AI との同時作業**を大きく強めました。見本のスライドは、実物の PowerPoint 2021 で開いて見直しました。

> **名前が Alledito（アレディート）に変わりました（旧 SlideCraft）**
>
> - 似た名前の製品が多いため、アプリの名前を変えました。設定・テンプレート・AI アプリの設定は引き継ぎ、`.scft` もそのまま開けます（[ADR-0055](docs/adr/0055-rename-to-alledito.md)）。
> - **Windows・Linux** — 前の版と同じ種類のインストーラーを実行すると、SlideCraft と置き換わります。Windows で `.exe` と `.msi` を替えるときは、先に SlideCraft をアンインストールしてください。
> - **Mac（Homebrew）** — `brew upgrade` だけでは入れ替わりません。次の 4 行を 1 回実行してください。
>
>   ```bash
>   brew update
>   brew trust --cask zyuuryuu/slidecraft/alledito
>   brew migrate --cask slidecraft
>   brew upgrade --cask alledito
>   ```
>
> - **Mac（`.dmg`）** — 古い `SlideCraft.app` は、自分で削除してください。
> - **Mac の Claude Desktop** — アプリの場所が変わるので、接続の画面でもう一度追加してください。
> - AI アプリ用のコマンドは `alledito-mcp` になりました。`slidecraft-mcp` も動きます。詳しくは[ガイドの「SlideCraft から上書きする」](https://zyuuryuu.github.io/slidecraft/guide/installation.html#from-slidecraft)にあります。
>
> **前の版から変わること（AI アプリとつないでいる方）**
>
> - 開いている資料は、自動では AI に見えなくなりました。✨ AI の「AI に共有」で資料ごとに渡します（[ADR-0047](docs/adr/0047-multiple-ai-sessions.md)）。
> - AI に「書き出して」と頼むと、ファイルが「書類」の `Alledito` フォルダにできます。同じ名前のファイルは上書きしません。
> - 入れ替えた後は、AI アプリも一度終了して開き直してください。新しい版の道具と案内は、開き直してから使われます。
>
> **前の版から変わること（全員）**
>
> - **スライドを自動では分けなくなりました。** 原稿の 1 枚は、いつも資料の 1 枚です。収まらないときは課題の一覧で知らせます。長い原稿を読み直すと、枚数が前より減ることがあります（[ADR-0053](docs/adr/0053-no-automatic-slide-split.md)）。
> - **日本語の書き方の指摘（読点・句点・長い箇条書き）をなくしました。**
> - **同じ原稿でも見た目が変わります。** 変わるのは、内蔵テンプレートの余白・書体・枠の位置、グラフの色と文字の大きさ、流れ図の線と箱の並び、文と図の置き場所、表の後に書いた文の位置（表の下に出ます）、中身の偏った 2〜3 列の幅、Mermaid に書いた色（効くようになりました）、表の揃え（区切り行の `:-:` と `--:` が効くようになりました）、ページ番号（2 枚目から出ます）です。保存済みの `.scft` は中のテンプレートを使い続けますが、図・グラフ・表と、文と図の置き場所は新しい描き方になります。`.scft` の形式は v0.6.0 と同じです。
> - **前の版の内蔵テンプレートで書き出した PPTX は、書き出し直してください。** PowerPoint で開くと、題名の色や文字の大きさが効いていませんでした。`.scft` は、開くときに自動で直ります。
>
> **前の版から変わること（MCP を自分のプログラムから使っている方・互換性）**
>
> - Alledito の画面とつないでいるときは、`docId` の無い呼び出しを `document-not-selected` で断ります。資料をもらうには `request_document` を使います（[ADR-0047](docs/adr/0047-multiple-ai-sessions.md)）。
> - 返事の形が変わりました。編集の返事は、増えた課題だけを載せ、残りは件数（`otherIssues`）になります。`beforeMd` は返しません。`get_template_capabilities` のレイアウトは 1 件 1 行の要約です。`create_template` は中身の代わりに番号（`templateId`）を返し、`use_template` で受け取ります（[ADR-0051](docs/adr/0051-ai-context-budget.md)・[ADR-0054](docs/adr/0054-issues-told-once.md)）。
> - `export_pptx`・`export_pdf`・`export_png`・`save_project` は、`dataBase64` の代わりに保存した場所（`path`・`file`）を返します。中身が要るときは `includeBase64: true`、ファイルを書かせたくないときは起動の引数に `--no-fs` を付けます。

### Added

#### グラフ

- **グラフの種類** — 棒グラフを積み上げ・100% の内訳・横棒・増減の内訳（ウォーターフォール）にでき、面グラフ・ドーナツ・散布図・バブルチャートも描けます。`labels: true` で値と合計を書き、`highlight` で見せたい棒や系列だけ色を残せます（[#1062](https://github.com/zyuuryuu/slidecraft/issues/1062)・[ADR-0049](docs/adr/0049-chart-settings.md)）。
- **報告書でよく見る書き込み** — 右の目盛り、線の端の系列名、目標の線と印、伸び率の矢印、点を指す注釈、0 から始まらない範囲の棒を足せます（[#1126](https://github.com/zyuuryuu/slidecraft/issues/1126)）。
- **棒と並ぶ表・くくり・名前ごとの色** — 棒 1 本ごとの数字や短い文を、棒と同じ行に並べられます（`table`）。続く棒を大かっこでまとめ（`groups`）、同じ名前にはどのページでも同じ色を付けられます（`colors`。[#1223](https://github.com/zyuuryuu/slidecraft/issues/1223)）。
- **編集できるグラフを、画面からも書き出せる** — 「📁 ファイル」の PPTX の下で「編集できるグラフ」を選ぶと PowerPoint のグラフとして出て、受け取った人が数値を直せます。上の書き込みも入ります。既定は今までどおり図形です（[#1062](https://github.com/zyuuryuu/slidecraft/issues/1062)）。
- **グラフの数字を、フォームのマス目で直せる** — 円・棒・折れ線・散布図・レーダー・4 象限・ガントの数字と名前を、元の記述を開かずに直し、項目や系列を足し引きできます（[#1068](https://github.com/zyuuryuu/slidecraft/issues/1068)）。

#### 図

- **計画の図** — ガントチャートに `style: roadmap` と書くと、作業名が棒の中に入り、重ならない作業は 1 行にまとまります。年度・半期・四半期・月の見出し、節目の点線、段階の帯（`phases`）、棒の色（`colors`）も付けられます（[#1215](https://github.com/zyuuryuu/slidecraft/issues/1215)）。
- **費用などを円の大きさで見せる 2×2 の図** — `quadrant` の点に `size` を書くと、面積が値に比例する円になります。領域の塗り（`highlight`）と点の色（`colors`）も決められます（[#1215](https://github.com/zyuuryuu/slidecraft/issues/1215)）。
- **入れ子の状態図とグループ** — Mermaid の `state 名前 { … }` や `subgraph` の中の `subgraph` を、枠の中に枠が並ぶ形で描きます（[#268](https://github.com/zyuuryuu/slidecraft/issues/268)）。
- **図形の中に文字を書ける** — layout ブロック（本文の中にカードや図形を組む書き方）の `<svg>` で、文字・透ける塗り・破線・矢印を使えます。循環、中心と周り、じょうご、重なる円などを、PowerPoint で編集できる図形として描けます。
- **図の向き・色・矢じりの指定** — 流れ図の向きを、狭い枠でも書いたとおりに保ちます（文字が読めなくなるときだけ変え、課題の一覧で知らせます）。Mermaid の色（`classDef`・`style`・`linkStyle`）、太い線、矢じりの無い線も図に出ます。フォームでも、向き・箱の色・矢じりを選べます（[#1341](https://github.com/zyuuryuu/slidecraft/issues/1341)）。
- **年表の間隔が、実際の年数に合う** — 期の名前がどれも日付で始まり、古い順に並んでいるときに、間隔を年月の差に合わせます。

#### 表

- **列の揃えと強調** — 区切り行に `:-:` と書くと中央、`--:` で右に揃います。表の下に `<!-- highlight: col=3 -->` と書くと、列・行・セルを色と線で目立たせられます。フォームのボタンからも付けられます（[ADR-0050](docs/adr/0050-table-alignment-and-highlights.md)）。
- **数字が見える表** — 値の大小をマスの濃さで見せる、数字の横に棒を描く、`61 / 27 / 12` を割合の棒にする、`○◔◑◕●` を塗り具合の違う円にする、の 4 つです。低いほど良い値には `good=low` を付けます（[ADR-0052](docs/adr/0052-table-values.md)）。
- セルの中の `<br>` で改行できます（[#1216](https://github.com/zyuuryuu/slidecraft/issues/1216)）。

#### 1 枚の組み立て

- **要素の多いページを、読みやすく置く** — 結論・図・表・数字・注記・出典など 5〜8 要素のページを 1 枚に収めます。横に並べる・下に置く・2 段に積むなどを比べて、いちばん読みやすい置き方を選びます。小見出しのある長い文は、見出しごとの列に分けます。
- **数字カードとグラフを 1 枚に並べる** — layout ブロックの中に `<diagram>` で図やグラフを書けます（[#1069](https://github.com/zyuuryuu/slidecraft/issues/1069)）。
- **主役になる大きな数字と、枠いっぱいに伸びるカード** — 本文の 3〜6 倍の文字（`xxx-large`・`4em` など）を足しました（[#1117](https://github.com/zyuuryuu/slidecraft/issues/1117)）。
- **2〜3 列の幅を、不均等にできる** — `<!-- col -->` で分けた列の幅を、`<!-- col width=40% -->` やフォームの「列の幅」で決められます。書かないときも、中身が偏ったページでは読みやすい幅に変えます。列ごとにカードや線が付いたレイアウト（内蔵の「Executive」など）では等幅のまま表示し、課題の一覧で知らせます（[ADR-0056](docs/adr/0056-column-widths.md)）。
- **比較の案とカードを、1 つだけ目立たせる** — 区切りを `<!-- compare * -->` か `<!-- card * -->` にします。フォームの「強調」でも切り替えられます。
- **右上の札 `Sticker:` と、章の一覧 `Tracker: on`** — 「速報」のような札や、今いる章に色の付いた一覧を、ページの右上に出せます。

#### AI との作業

- **複数の AI と同時に作業** — 会話ごとに別の資料を並べて作れます。利用者や別の会話が変えたスライドを、AI が知らないまま上書きすることはありません。「AI の変更」には、どの AI が変えたかが出ます（#1008・#1011・#1019）。
- **1 つの資料だけ共有を終える** — ほかの資料の共有を続けたまま、その資料だけを手元に戻せます（#1012）。
- **AI が選べる、経営報告のページの型 16 種** — 結論と根拠・KPI・増減要因・要因の分解・案の比較・ロードマップなどです。AI アプリは「どんな問いに答えるページか」で型を選びます。見本は `samples/deck-06-report-patterns.md` です（[#1082](https://github.com/zyuuryuu/slidecraft/issues/1082)）。

#### フォーム・保存・テンプレート

- **資料のタブ** — 開いている資料を、上部バーの下にタブで並べます。「＋」で新しい資料を作れ、AI と共有中の資料には「共有中」と出ます。最後の 1 つを閉じると、空の資料に戻ります。
- **本文を、フォームの 1 つの欄に自由に書ける** — Markdown の記号を知らなくても、行頭の「・」「●」「1.」「（1）」「①」は箇条書きや番号に、全角の空白やタブの字下げは段になります。Word の箇条書きを貼っても同じように読み、Excel のマスを貼ると表になります。打った文字が入力中に書き換わることはありません。
- **カードをフォームで直す** — アイコン・色・背景を選び、カードの追加・削除・並べ替えと、1 行に並べる数も変えられます（[#1002](https://github.com/zyuuryuu/slidecraft/issues/1002)）。
- **閉じる前の確認と、異常終了のあとの復元** — 保存していない変更があれば、閉じる前に「保存する・保存しない・キャンセル」を聞きます（macOS の ⌘Q・Dock の「終了」・ログアウトでも同じです）。停電や異常終了のあとは、次の起動で、保存していなかった資料を戻せます（[#1033](https://github.com/zyuuryuu/slidecraft/issues/1033)）。
- **上書き保存と Ctrl+S** — 一度保存した資料は、聞かずに同じファイルへ保存します。Ctrl+S（Mac は ⌘S）、Ctrl+Shift+S（名前を付けて保存）、Ctrl+O（開く）が使えます。
- **ファイルをウィンドウに落として開ける** — `.scft` は新しいタブで開き、`.pptx`・`.potx` はテンプレートとして取り込みます（デスクトップアプリ）。
- **テンプレートの色替え** — 「テンプレート調整」で、アクセントの色や背景の色を替えられます。文字が読みにくくなる色では警告を出します（#860）。
- **「Executive」に引用、「Campaign」にカード 3 枚と結論の帯** のレイアウトを足しました（#872）。

#### 読み上げへの対応

- **図・グラフ・表・カードに代替テキスト** — 書き出した PPTX に、読み上げソフトが読む説明が入ります（例:「円グラフ。国内 60、海外 40」）。原稿から自動で作ります。飾りの図形には「装飾用」の印が付きます（[#1120](https://github.com/zyuuryuu/slidecraft/issues/1120)・[#1144](https://github.com/zyuuryuu/slidecraft/issues/1144)・[#1279](https://github.com/zyuuryuu/slidecraft/issues/1279)）。

### Changed

#### 内容の扱い

- **スライドを自動では分けない** — これまでは、本文が枠に収まらないと「（続き）」の付いたスライドを足していました。これからは、読める置き方を探し、入らないときだけ本文の文字をテンプレート自身の次の段の大きさ（12pt 以上）にし、それでも入らない分を課題の一覧で知らせます。分けたいときは、原稿に `---` を書くか、AI に頼みます（MCP `split_overflowing_slides`）。保存済みの `.scft` は、分かれた枚数のまま開きます（[ADR-0053](docs/adr/0053-no-automatic-slide-split.md)）。
- **課題の警告を、見える害のあるものだけに** — 文字が枠に収まるかを、実際の書体の幅と PowerPoint の行の高さで測ります。試した 8,580 枚では、間違った「はみ出し」の警告が 48 枚から 2 枚に、見逃しが 60 枚から 7 枚に減りました。並び順も、出力で消える内容・はみ出し・その他の順にしました（[#1096](https://github.com/zyuuryuu/slidecraft/issues/1096)・[ADR-0054](docs/adr/0054-issues-told-once.md)）。
- **出典と注記** — 出典の行に「出典：」を付け、本文の終わりの `※ …` を出典の上に小さく置きます。ほかのページに出典がある資料で、数字の図表に出典が無いページを知らせます。

#### 見た目

- **内蔵テンプレート 6 種の仕上げ** — 題名・本文・表・図の左端を 1 本にそろえ、列の幅とすき間を等しくしました。数値を大きく見せ、比較・カード・結論は淡い面に載せます。本文は「游ゴシック Medium」、太字は本物の太字がある「Yu Gothic」で書きます。配布資料の本文は 12pt から 14pt になりました。
- **内容の少ないページの空きを減らす** — 項目の間と、箱の中の文字と余白を、枠に合わせて広げます。箇条書きだけのページの文字の大きさは、どのページでも同じです（#977）。
- **文と図の置き場所** — 横に並べる場合と下に置く場合の、実際に描く大きさを比べて選びます。横に並べるときは、図・グラフ・表に広い側を割り当てます。会社のテンプレートにも効きます（#1074・#1108）。
- **グラフと Mermaid 図の文字を大きく** — グラフの目盛りと項目名は本文の 8 割ほど、流れ図の箱の文字は 14〜18pt を目安にします。読めない大きさになる図は、箱の形・間隔・向きを変えて並べ直します。長い項目名は 2 行に分けます（[#1097](https://github.com/zyuuryuu/slidecraft/issues/1097)）。
- **グラフの色** — 系列の色を、テンプレートのテーマの色から取ります。増減要因のグラフは増が緑・減が赤、「満足／不満」のような割合は良い側が緑・悪い側が赤です。自分で決めた色はそのまま使います（[#960](https://github.com/zyuuryuu/slidecraft/issues/960)・[#1080](https://github.com/zyuuryuu/slidecraft/issues/1080)・[#1223](https://github.com/zyuuryuu/slidecraft/issues/1223)）。
- **題名と短い文を、語の途中で折らない** — 「システ／ム」のように切れたり、最後の 1 文字だけが次の行に落ちたりしていた文を、文節の切れ目で折ります。表のセル、カード、グラフの項目名も同じです。会社のテンプレートでは、悪い所で折れるときだけ直します。原稿は変わりません。
- **表の列の幅** — 担当や期限のような短い言葉が折れないように幅を配ります。縦の罫線をなくし、「1,200 円」のような単位の付いた数も右にそろえます。
- **結論（`Takeaway:`）がどのレイアウトでも出る** — 置き場の無いレイアウトでは出ていませんでした。箱の並ぶページでは箱の下、それ以外では題名のすぐ下などに出します（[#1266](https://github.com/zyuuryuu/slidecraft/issues/1266)・[#1282](https://github.com/zyuuryuu/slidecraft/issues/1282)）。

#### 画面

- **上部バーの「🎨 テンプレート」を「📁 ファイル」にまとめました** — プレビューの上のテンプレート名を押しても、同じ画面が開きます（#843）。
- **読みやすく、押しやすく、分かりやすい言葉に** — 薄かった文字を濃くし、小さかったボタンを 24×24 px 以上にしました。レイアウトは「Column.2Body.Equal」ではなく「2 列」のように出ます。
- **画面の文言を、短く事実だけを伝える文体に** — AI アプリの「登録」は「設定に追加」に変わりました。AI と共有中の案内は、実際にできない操作だけを並べます。
- **項目の移動と削除のボタンを、編集中の項目だけに表示** — KPI・手順・カード・比較のフォームで、編集中の項目かマウスを乗せた項目だけに出ます。Tab キーでも操作できます。
- **AI アプリとつなぐ手順** — 「設定に追加 → AI アプリで依頼 → 許可」と今の位置を出します。許可は「許可したアプリ」から取り消せます（[#988](https://github.com/zyuuryuu/slidecraft/issues/988)）。

#### AI アプリ・MCP

- **AI に見えるのは、渡した資料だけ** — 「AI に共有」でできた文（1 回限り・10 分の共有コード入り）を会話に送るか、AI からの依頼に画面で［許可］します。AI が作った資料は、その AI がそのまま使えます。許可は 1 件ずつ取り消せ、最後に使ってから 24 時間で切れます（#1008・[ADR-0047](docs/adr/0047-multiple-ai-sessions.md)）。
- **AI は `docId` を毎回渡す** — 利用者が見ている資料を、AI が取り違えて書き換えることがなくなります。`select_document` は AI の接続から外し、AI の `close_document` は使う許可を返すだけになりました。Alledito を AI アプリだけで使うときの動きは変わりません（#1009）。
- **AI が使うトークンを減らす** — AI がまだ知らないことだけを返します。32 枚の資料を 10 か所直す作業で、道具の応答は 63,553 から 19,308 トークンに減りました（推定）。同じ警告は繰り返し送りません（[ADR-0051](docs/adr/0051-ai-context-budget.md)・[ADR-0054](docs/adr/0054-issues-told-once.md)）。
- **AI の書き出しは「書類」の `Alledito` フォルダへ** — PPTX・PDF・PNG と `.scft` が、そのままファイルになります。これまでは、起動の設定が無いとファイルの中身を文字のまま AI に渡していました。
- **AI の見た目の確認を軽く、速く** — 1 枚の画像を 960×540 にし、画像トークンを 1,196 から 700 に減らしました。2 枚目からの待ち時間は約 0.4 秒から約 0.07 秒になりました（開発用の Linux で計測。[#850](https://github.com/zyuuryuu/slidecraft/issues/850)・[#852](https://github.com/zyuuryuu/slidecraft/issues/852)）。

### Removed

- **日本語の書き方の指摘** — 読点「、」・句点「。」・28 字を超える箇条書きの 3 つの指摘と、「句読点整形」の提案をなくしました。正しい文章にも出て、本当の問題が埋もれていたためです。規則の名前（`touten-used`・`kuten-used`・`long-bullet`）を `set_review_rules` で指定する手順が残っていても、エラーにはならず無視されます。

### Fixed

#### PowerPoint で開いたとき

- **内蔵テンプレートの文字の大きさ・色・太字が、PowerPoint で効いていなかった** — 濃い帯の上の題名が黒くなる、題名も本文も同じ大きさになる、題名が「タイトルなし」になる、という出方でした。前の版で保存した `.scft` のテンプレートも、開くときに直します。**書き出し済みの PPTX は直らないので、この版で書き出し直してください。**
- **PowerPoint だけで見え方が変わっていた所** — リンクの色、SVG の画像、日本語の書体、円グラフの「値と割合」などを直し、同じ間違いを自動テストで見張ります。行が「、」「。」から始まることも、ほぼ水平な矢印が傾くこともなくなりました。
- **ページ番号が、どの書き出しにも出ていなかった** — PowerPoint のページ番号として、2 枚目から入ります（[#1088](https://github.com/zyuuryuu/slidecraft/issues/1088)）。
- 書き出した PPTX の ZIP に、中身の無いフォルダの項目が入らないようにしました（[#1199](https://github.com/zyuuryuu/slidecraft/issues/1199)）。

#### 内容が消える・違って出る

- **グラフの数字** — 負の値が消えたり上向きに描かれたりする、`1,200` が 1 と 200 に分かれる、年を引用符なしで書くと書き出せない、という問題を直しました。項目と値の数が合わないときは知らせます（[#1057](https://github.com/zyuuryuu/slidecraft/issues/1057)・[#1058](https://github.com/zyuuryuu/slidecraft/issues/1058)・[#1090](https://github.com/zyuuryuu/slidecraft/issues/1090)）。
- **図の題名や補足が、黙って消えていた** — 並べた円グラフの題名や、年表の補足が出ます。描けない文字は、課題の一覧で知らせます（[#1114](https://github.com/zyuuryuu/slidecraft/issues/1114)・[#1118](https://github.com/zyuuryuu/slidecraft/issues/1118)）。
- **Mermaid の流れ図で、箱と線が消えていた** — 空白なしの矢印や `A & B --> C`、日本語の id、`;` の区切りを読みます。読めない書き方のある図は、Mermaid が描いた絵で出します（[#1136](https://github.com/zyuuryuu/slidecraft/issues/1136)）。
- **カード・列・数字のページ** — 印を題名より前に書くと 1 つ目の項目が消える、左右に分けた図が同じ側に入る、数字が説明の枠に入る、`##` の記号がそのまま出る、という問題を直しました（[#1137](https://github.com/zyuuryuu/slidecraft/issues/1137)・[#1140](https://github.com/zyuuryuu/slidecraft/issues/1140)・[#1184](https://github.com/zyuuryuu/slidecraft/issues/1184)・[#1193](https://github.com/zyuuryuu/slidecraft/issues/1193)・[#1267](https://github.com/zyuuryuu/slidecraft/issues/1267)・[#1276](https://github.com/zyuuryuu/slidecraft/issues/1276)）。
- **2 つの領域に分けたページ** — 表と出典を一緒に書くと 2 つ目の領域が消える、題より前に書いた出典などが消える、領域の中の layout ブロックが HTML のまま出る、という問題を直しました（[#1323](https://github.com/zyuuryuu/slidecraft/issues/1323)・[#1327](https://github.com/zyuuryuu/slidecraft/issues/1327)・[#1331](https://github.com/zyuuryuu/slidecraft/issues/1331)）。
- **章の名前（`Kicker:`）** — 出典・2 つの領域・表と一緒に書くと消えることがありました。題の上に出ます（[#1335](https://github.com/zyuuryuu/slidecraft/issues/1335)）。
- **表や図の後に書いた文が、その下に出る** — 表の上や左に出ていました（[#1325](https://github.com/zyuuryuu/slidecraft/issues/1325)）。
- **章扉の副題** — AI やフォームで直すと消えることがある問題と、消えないのに警告が出る問題を直しました。会社のテンプレートの章扉でも出ます（[#870](https://github.com/zyuuryuu/slidecraft/issues/870)・[#1089](https://github.com/zyuuryuu/slidecraft/issues/1089)・[#1020](https://github.com/zyuuryuu/slidecraft/issues/1020)）。
- 本文に打った `---` や閉じていない ` ``` ` で、後ろのスライドが崩れる問題を直しました（[#998](https://github.com/zyuuryuu/slidecraft/issues/998)・[#1017](https://github.com/zyuuryuu/slidecraft/issues/1017)）。
- 図が 1 つ正しくないと書き出しが英語の 1 文だけで止まっていたのを、どのスライドかと直し方を日本語で出すようにしました（[#1093](https://github.com/zyuuryuu/slidecraft/issues/1093)）。
- フォームで「2. 課題」のような題名を編集すると、番号が 1 に変わる問題を直しました。題名・副題・結論などの行頭の番号と記号は、書いたまま残ります（[#1306](https://github.com/zyuuryuu/slidecraft/issues/1306)）。
- ドーナツの中央の 2 行の文字を、フォームで編集しても改行が残ります（[#1302](https://github.com/zyuuryuu/slidecraft/issues/1302)）。
- 文字がページの下で切れるスライドを、PDF・PNG・HTML を書き出したあとに知らせます。

#### 会社のテンプレート

- **会社のデザインが、内蔵のものに置き換わることがあった** — 「テンプレート調整」のあとや、起動してすぐファイルを開いたときに起きていました（[#1084](https://github.com/zyuuryuu/slidecraft/issues/1084)・[#1085](https://github.com/zyuuryuu/slidecraft/issues/1085)）。
- **壊れたテンプレートを受け取らない** — 中身が壊れた `.pptx` をテンプレートにすると、警告なしで資料ができ、書き出したファイルを PowerPoint で開けませんでした。受け取るときにエラーにして、理由を伝えます（[#1339](https://github.com/zyuuryuu/slidecraft/issues/1339)）。
- **`.potx` を取り込めるように**しました（[#1092](https://github.com/zyuuryuu/slidecraft/issues/1092)）。
- **専用のレイアウトが無くても、カード・手順・数字・比較を全部描く** — 3 つ目以降が消えていました。テンプレートの色と書体の、PowerPoint で直せる図形で並べます（[#1109](https://github.com/zyuuryuu/slidecraft/issues/1109)）。
- **題名・副題・図・本文が消えたり、小さな枠に入ったりしていた** — 題名の枠が無いレイアウトや、本文の上の細い枠を避けて選びます。副題の枠が無いテンプレートでも副題を描き、本文と図が枠より多いページでは面を分けて並べます（[#1050](https://github.com/zyuuryuu/slidecraft/issues/1050)・[#1106](https://github.com/zyuuryuu/slidecraft/issues/1106)・[#1110](https://github.com/zyuuryuu/slidecraft/issues/1110)・[#1111](https://github.com/zyuuryuu/slidecraft/issues/1111)・[#1194](https://github.com/zyuuryuu/slidecraft/issues/1194)）。
- **スライドマスターが 2 つ以上あるテンプレート** — 2 つ目以降の背景・配色・書体・枠を正しく読みます。自動で選ばれるレイアウトが変わることがあります（#99）。
- **飾りをテンプレートどおりに描く** — 斜めの線、回転、重なり順、影、画像の塗り、切り抜き、隠した図形、レイアウトごとの配色が、プレビュー・PDF・PNG でも PPTX と同じに出ます（[#1119](https://github.com/zyuuryuu/slidecraft/issues/1119)・[#1135](https://github.com/zyuuryuu/slidecraft/issues/1135)・[#1153](https://github.com/zyuuryuu/slidecraft/issues/1153)・[#1163](https://github.com/zyuuryuu/slidecraft/issues/1163)・[#1188](https://github.com/zyuuryuu/slidecraft/issues/1188)）。
- **右上の札と章の一覧** — 題名が上端の幅いっぱいにあるテンプレートでも、題名の下に出ます。置けないときは課題で知らせます（[#1301](https://github.com/zyuuryuu/slidecraft/issues/1301)）。
- **箇条書きの段** — 段ごとの記号・色・字下げをテンプレートどおりに描きます。空白 4 つの字下げが 2 段下がる問題も直しました。
- 日本語版 PowerPoint の標準のテンプレートで、箇条書きが左半分に寄る問題を直しました（[#1046](https://github.com/zyuuryuu/slidecraft/issues/1046)）。改行や `&` の入ったレイアウト名も正しく出ます（[#1047](https://github.com/zyuuryuu/slidecraft/issues/1047)）。

#### プレビュー・PDF・PNG と PPTX の違い

- 題名と本文の太さ・色・位置、枠の余白、行の高さ、空行、角丸の丸みを PPTX に合わせました（[#966](https://github.com/zyuuryuu/slidecraft/issues/966)・[#1086](https://github.com/zyuuryuu/slidecraft/issues/1086)・[#1091](https://github.com/zyuuryuu/slidecraft/issues/1091)・[#1145](https://github.com/zyuuryuu/slidecraft/issues/1145)）。
- 4:3 や A4 のテンプレートで、PDF・PNG・HTML が 16:9 の紙になっていたのを直しました（[#1087](https://github.com/zyuuryuu/slidecraft/issues/1087)）。

#### 図・グラフの読みやすさ

- **流れ図** — 線が関係のない箱を横切らず、「はい」「いいえ」は自分の線のすぐ横に出ます。担当の帯・グループの枠・戻る線が、題名やスライドの外にはみ出しません（[#1098](https://github.com/zyuuryuu/slidecraft/issues/1098)・[#1113](https://github.com/zyuuryuu/slidecraft/issues/1113)・[#1115](https://github.com/zyuuryuu/slidecraft/issues/1115)）。
- **グラフの数字** — 数字どうし、線、棒と重なりません。軸の数字は「50,000」の書き方にそろえ、左右の目盛りの 0 を同じ高さに置きます。円グラフの題名は円の真上に出て、6% ほどの狭い扇にも割合を書きます（[#1129](https://github.com/zyuuryuu/slidecraft/issues/1129)・[#1205](https://github.com/zyuuryuu/slidecraft/issues/1205)・[#1213](https://github.com/zyuuryuu/slidecraft/issues/1213)・[#1223](https://github.com/zyuuryuu/slidecraft/issues/1223)）。
- **シーケンス図の文字** — 本文や表と並べたシーケンス図の文字を、置き場所に合わせた大きさにします。補足（`Note`）は、箱を文字に合わせて広げるか折り返すので、文字だけが小さくなることがなくなりました。自分宛てのメッセージの文字が、折れて次の文字と重なることもありません（[#1320](https://github.com/zyuuryuu/slidecraft/issues/1320)・[#1321](https://github.com/zyuuryuu/slidecraft/issues/1321)・[#1359](https://github.com/zyuuryuu/slidecraft/issues/1359)）。
- **流れ図の箱の位置** — 枠の外の箱が、つながる相手とまっすぐ並び、そこへの線どうしが交差しません。箱の位置を指定したときも、線が箱の名前に重ならず、囲みが中の箱に合います（[#1328](https://github.com/zyuuryuu/slidecraft/issues/1328)・[#1332](https://github.com/zyuuryuu/slidecraft/issues/1332)・[#1360](https://github.com/zyuuryuu/slidecraft/issues/1360)）。
- **表・出典・番号** — 小見出しの下の表は、空きに合わせて文字を大きくします。長い出典は折り返します。章の名前や結論の枠があるレイアウトで、表が題に重なったり見えなくなったりしません。番号付きの箇条書きは、番号と文がくっつかず、2 列に組まれても番号が続きます（[#1324](https://github.com/zyuuryuu/slidecraft/issues/1324)・[#1326](https://github.com/zyuuryuu/slidecraft/issues/1326)・[#1333](https://github.com/zyuuryuu/slidecraft/issues/1333)・[#1350](https://github.com/zyuuryuu/slidecraft/issues/1350)・[#1351](https://github.com/zyuuryuu/slidecraft/issues/1351)）。
- layout ブロックの外側の要素に書いた `font-size` が、中の文字にも効きます（[#1334](https://github.com/zyuuryuu/slidecraft/issues/1334)）。
- **4 象限の図** — 点の名前が、中央の線や領域の名前に重なりません（[#1175](https://github.com/zyuuryuu/slidecraft/issues/1175)）。
- **数字カード** — 「420時間」「123,456 億円」のような値が、途中で折れて下の行に重なる問題を直しました。

#### アプリ

- **F5 や Ctrl+R で、開いている資料が消えていた** — 読み直しを止めました。右クリックの「更新」も同じです。
- **保存や書き出しの失敗を知らせる** — 書き込めない場所を選ぶと、何も出ないまま保存されていませんでした。
- 直前の操作と文字の入力を、別々に「元に戻す」ようにしました。
- **Windows** — AI アプリを開いたままでも `.exe` で新しい版を入れられます。インストーラーのアイコンも Alledito のものになりました（[#1038](https://github.com/zyuuryuu/slidecraft/issues/1038)）。
- **AI とのつながり** — 同じ AI アプリを 2 つ以上開くと先の接続が切れる問題、［許可］の前に AI アプリが終了すると拒否され続ける問題、AI が作った資料が 2 つのタブに出る問題を直しました（#1007・#1008・#1010・#1034）。
- **AI と共有中の編集** — 送信の瞬間に AI が同じ資料を変えても、入力した文字が残ります。画像を貼り付けたときは、追加できない理由を知らせます（[#1304](https://github.com/zyuuryuu/slidecraft/issues/1304)・[#1307](https://github.com/zyuuryuu/slidecraft/issues/1307)）。
- **後から取り込んだテンプレートも AI の一覧に出る** — AI が Alledito を使い始めた後に取り込んだテンプレートが出ず、削除したものは残っていました。どちらもすぐに反映します。Alledito を開いていないときの AI への案内からは、不要な AI アプリの再起動を外しました（[#1318](https://github.com/zyuuryuu/slidecraft/issues/1318)・[#1319](https://github.com/zyuuryuu/slidecraft/issues/1319)）。
- AI が作った資料の名前が、テンプレート名ではなく 1 枚目の題名になります（[#1303](https://github.com/zyuuryuu/slidecraft/issues/1303)）。
- デスクトップアプリの Claude Code だけが入っている PC でも、✨ AI に Claude Code が出ます（[#1005](https://github.com/zyuuryuu/slidecraft/issues/1005)）。
- AI アプリだけで使うときも、画面と同じ内蔵テンプレート 6 種を選べます（[#1121](https://github.com/zyuuryuu/slidecraft/issues/1121)）。

### 分かっている制限

- 内蔵テンプレート「Executive」の円グラフでは、項目が 5 つ以上あると、5 つ目からの紫と桃色がテンプレートの色から浮きます。`colors` で項目の色を決めると避けられます（[#1278](https://github.com/zyuuryuu/slidecraft/issues/1278)）。
- 登場人物が 4 人のシーケンス図を、10 行の本文や 6 行の表と並べると、テンプレートによっては文字が 8pt より小さくなります。そのページは課題の一覧で知らせます。図を別のスライドに分けると避けられます（[#1320](https://github.com/zyuuryuu/slidecraft/issues/1320)）。
- SlideCraft から上書きした Windows では、インストール先のフォルダの名前が `SlideCraft` のまま残ります。動きには影響しません。

1 件ずつの詳しい記録は [docs/shipped.md](docs/shipped.md) にあります。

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
