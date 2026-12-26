---
layout: home

hero:
  name: SlideCraft
  text: Markdown → PowerPoint
  tagline: テンプレートは変えない。編集は変わらない。仕上がりだけ、人が作ったように。
  actions:
    - theme: brand
      text: スターターガイド
      link: /guide/getting-started
    - theme: alt
      text: インストール
      link: /guide/installation
    - theme: alt
      text: GitHub
      link: https://github.com/zyuuryuu/slidecraft

features:
  - icon: 📝
    title: Markdown で書く
    details: 見出し・箇条書き・表・図を Markdown で。カードや番号付きの手順、赤丸・赤枠での強調も書けます。配置や装飾はテンプレートとエンジンにまかせて、内容に集中できます。
  - icon: 📊
    title: 12 種のネイティブ図＋Mermaid
    details: フローチャート・シーケンス・ガント・KPI ほか 12 種を編集可能な PPTX 図形として出力。class/state/ER/mindmap は Mermaid 経由で。
  - icon: 🎨
    title: 会社のテンプレートも、内蔵の 6 種も
    details: 会社の .pptx を取り込むと、色・フォント・レイアウトをそのまま適用。手元にテンプレートが無ければ、報告書・配布資料・提案・経営会議・マーケなど用途別の内蔵 6 種から選べます。
  - icon: 🤖
    title: いつもの AI アプリと作る
    details: Claude・GitHub Copilot・Cursor などを見つけて、確認 1 回で接続。スライドに依頼メモを付けて頼み、AI が変えたところは 1 件ずつ確かめて戻せます。
  - icon: 🖥
    title: フォームで手直し
    details: 表はマス目で、KPI・手順・カード・比較は項目ごとの欄で直せます。Markdown を書かなくても、体裁を保ったまま最後の仕上げを自分で決められます。
  - icon: 🔒
    title: オフラインでも使える
    details: AI なしでも、書く・直す・書き出すまですべて動きます。クラウドに送りたくない資料には、手元だけで動く内蔵 AI（llamafile）を使えます。
---

## SlideCraft とは

**SlideCraft** は、Markdown/YAML で書いたスライドを **会社テンプレートの PowerPoint** に流し込んで
`.pptx` を作るデスクトップアプリ（Tauri v2 + React + TypeScript）です。テキストは Markdown で書き、
配置・装飾はテンプレートとエンジンにまかせる分業で、**フォントやレイアウトを崩さずに**整ったスライドを作れます。

- **書く** — Markdown（[執筆ガイド](/guide/markdown-authoring)・[図](/guide/diagrams)）
- **見る／直す** — テンプレートの色・フォントを反映したプレビューで、内容とデザインを分けて手直し（[二段階編集](/guide/editing-and-export)）
- **出す** — 編集可能な図形で構成された `.pptx`、PDF、PNG 画像、または遷移つきスタンダロン HTML
- **AI と作る** — ふだんの AI アプリとつないで、下書きも手直しも頼めます（[支援 AI の設定](/guide/ai-setup)・[MCP ガイド](/guide/mcp)）

まずは [インストール](/guide/installation) → [スターターガイド](/guide/getting-started) へ。

::: tip 早期版（0.x 系）
最新版で変わった点は [変更履歴](/changelog) にあります。0.x 系のため、MINOR 更新でも破壊的変更があり得ます。不具合や要望は [問題の報告](/guide/reporting-issues) からどうぞ。
:::
