/**
 * template-presets-magazine.ts — ビジュアルデッキ「マガジン」のプリセット（#839 で手作りの .pptx から作り直し・純粋データ R2）。
 *
 * 雑誌風のビジュアルデッキ。#822 の方向性「案 2 ボールド・グラフィック」。
 *  - 配色（2026-12-19 オーナー指摘「濃い青の背景が多い」を受けて用途で決めた）: 主役はコーラル CF3628（割り当て案 E8402F を文字の比のため一段深く）、
 *    地と見出しの帯は墨 1E1B1A、本文の地は生成り FBF8F3。面はグラデーション（surfaces）。数字はコーラルのタイル。紺は使わない。
 *  - 型: chrome "sidebar"（左の墨の帯に見出し）。表紙は全面コーラルに大きな墨の円、章扉は墨の地にコーラルの円。
 *  - 旧手作り版（14 レイアウト・番号つきの日本語名）の役割はすべて受け皿を残す。旧名→新名の対応は
 *    tests/magazine-redesign-839.test.ts の LEGACY_NAMES（旧名で指定した原稿は unknown-layout-pin で案内し、
 *    自動選択に落ちる）。旧版は tests/fixtures/templates に「旧手作り」として残し、手作りテンプレの検出のテストに使う。
 */
import type { StylePreset } from "./template-presets";

export const MAGAZINE_PRESET: StylePreset = Object.freeze({
  name: "ビジュアルデッキ マガジン",
  palette: Object.freeze({
    background: "1E1B1A", // 墨（章扉・締めの地／本文スライドの左の帯）
    canvas: "FBF8F3", // 生成り（本文の地）
    titleText: "FFFFFF",
    bodyText: "2B2724",
    subtle: "E9E2DA", // 墨の上の補助文字
    muted: "6F6862",
    accent: "CF3628", // コーラル。生成りの上の小さな文字も、コーラルの地の白文字も 4.5:1 以上（割り当て案 E8402F を一段深く）
    accent2: "2F7A75", // 比較の 2 つ目（青緑。生成りの上で 4.5:1 以上）
    emphasis: "CF3628",
  }),
  fonts: Object.freeze({ major: "Yu Gothic", minor: "Yu Gothic Medium", minorEa: "Yu Gothic Medium" }),
  layouts: Object.freeze([
    // ── 旧手作り版の役割（旧名は LEGACY_NAMES）──
    "Title.1Title.Single", // 00_表紙
    "Statement.1Message.Single", // 02_ステートメント
    "Section.1Title.Single", // 01_章扉
    "Column.2Body.Equal", // 03_本文（2カラム）
    "Closing.1Steps.Single+1Notes", // 06_まとめ
    "KPI.1Value.Single", // 05_ビッグナンバー
    "Image.FullBleed+1Caption", // 04_フルブリード画像
    "Quote.1Message.Single+1Attribution", // 07_引用
    "Summary.1Agenda.Single", // 08_目次
    "KPI.3Value.Equal", // 09_KPIハイライト
    "Summary.3Block.Equal", // 10_画像３連（カード 3）
    "Process.4Step.Sequential", // 11_プロセス
    "Compare.2Option.Versus", // 12_課題と対策
    "Content.1Body.Single", // 13_本文（1カラム）
    // `<!-- section -->` の章扉（章一覧つき）。無いと本文レイアウトに落ちる
    "SectionNav.1TitleList.Single",
    // ── 追加 ──
    "Title.1Title.Single+1Summary",
    "Content.1Body.Single+1Callout",
    "Content.1Body.Single+1Notes",
    "Content.1Body.Single+1Source",
    "Content.1Body.Single+1Kicker",
    "Column.2Body.MainSub",
    "Column.3Body.Equal",
    "Summary.2Block.Equal",
    "KPI.2Value.Equal",
    "KPI.4Value.Grid",
    "Process.3Step.Sequential",
    "Media.1Body+1Image",
    "Media.1Caption+1Image",
    "Gallery.2Image.Equal",
    "Gallery.4Image.Grid",
    "Table.1Table.Single+1Source",
    "Chart.1Chart.Single",
    "Chart.1Chart.Single+1Analysis",
    "Chart.2Chart.Equal",
    "Closing.1CTA+1Contact",
  ]),
  density: Object.freeze({ bodyPt: 18, marginIn: 0.8 }),
  roomyBody: true,
  chrome: "sidebar",
  // 面のグラデーション（2026-12-19 オーナー依頼「背景をもっとプロっぽく」）。墨は左上に光、コーラルは右下へ深く、
  // 生成りは下へわずかに温かく。文字との比は tests/template-gradient-contrast.test.ts が全停止色で検査する。
  surfaces: Object.freeze({
    dark: { radial: { cx: 0.2, cy: 0.15 }, stops: [{ pos: 0, color: "35302D" }, { pos: 55, color: "background" }, { pos: 100, color: "141211" }] },
    panel: { angle: 90, stops: [{ pos: 0, color: "2C2826" }, { pos: 100, color: "161413" }] },
    accent: { angle: 45, stops: [{ pos: 0, color: "accent" }, { pos: 100, color: "A82A1E" }] },
    light: { angle: 90, stops: [{ pos: 0, color: "canvas" }, { pos: 100, color: "F8F4EE" }] },
  }),
  decos: Object.freeze({
    // 表紙: 全面コーラル（bg 上書き）に、右へはみ出す大きな墨の円
    "Title.1Title.Single": [{ x: 8.4, y: 1.2, w: 7.0, h: 7.0, color: "background", shape: "ellipse", gradient: { radial: { cx: 0.3, cy: 0.25 }, stops: [{ pos: 0, color: "3A3431" }, { pos: 100, color: "141211" }] } }],
    "Title.1Title.Single+1Summary": [{ x: 0.8, y: 1.1, w: 0.9, h: 0.09, color: "accent" }],
    "Statement.1Message.Single": [{ x: 10.6, y: 4.7, w: 4.2, h: 4.2, color: "accent", shape: "ellipse", gradient: { radial: { cx: 0.3, cy: 0.25 }, stops: [{ pos: 0, color: "F0644E" }, { pos: 100, color: "B32D20" }] } }],
    "Section.1Title.Single": [{ x: 8.2, y: 2.0, w: 6.8, h: 6.8, color: "accent", shape: "ellipse", gradient: { radial: { cx: 0.3, cy: 0.25 }, stops: [{ pos: 0, color: "F0644E" }, { pos: 100, color: "B32D20" }] } }],
    "SectionNav.1TitleList.Single": [{ x: 10.8, y: 4.6, w: 4.0, h: 4.0, color: "accent", shape: "ellipse", gradient: { radial: { cx: 0.3, cy: 0.25 }, stops: [{ pos: 0, color: "F0644E" }, { pos: 100, color: "B32D20" }] } }],
    "Closing.1Steps.Single+1Notes": [{ x: 0.8, y: 1.05, w: 0.9, h: 0.09, color: "accent" }],
    "Closing.1CTA+1Contact": [{ x: 10.4, y: 4.6, w: 4.2, h: 4.2, color: "accent", shape: "ellipse", gradient: { radial: { cx: 0.3, cy: 0.25 }, stops: [{ pos: 0, color: "F0644E" }, { pos: 100, color: "B32D20" }] } }],
  }),
  overrides: Object.freeze({
    "Title.1Title.Single": {
      bg: "accent",
      placeholders: {
        "CategoryLabel.Top": { w: 6.8, color: "titleText" }, // コーラルの地でコーラルの文字は沈むため白に
        "Title.Center": { w: 6.8, h: 1.9, fontSize: 34 }, // 円（x≥8.4）の手前で 2 行に収める
        "Subtitle.Center": { w: 6.8, y: 4.15, color: "titleText" },
        "Date.Bottom": { w: 6.0, color: "titleText" },
        "Footer.Bottom": { color: "titleText" },
      },
    },
    "Statement.1Message.Single": { placeholders: { "Supporting.Bottom": { w: 9.0, h: 1.6 } } }, // 円（x≥10.6）の手前で折り返し、3 行入る高さに（#958）
    "Section.1Title.Single": { placeholders: { "SectionLabel.Top": { color: "subtle" }, "Title.Center": { w: 6.6 }, "Description.Bottom": { w: 6.6 } } },
    // 表紙 2: 内蔵定義の要約は本文色（墨）・ラベルは accent で、墨の地では読めない（比 1.2:1・3.7:1）。薄色に
    "Title.1Title.Single+1Summary": { placeholders: { "CategoryLabel.Left": { color: "subtle" }, "Summary.Right": { color: "subtle" } } },
    "SectionNav.1TitleList.Single": { placeholders: { "ChapterList.Bottom": { w: 9.0 } } },
    // 全面画像: 内蔵定義の地＝titleText（白）では白地に白文字になるので、地を墨・文字を白に（Pitch と同じ・#838）
    "Image.FullBleed+1Caption": { bg: "background", placeholders: { "Caption.BottomLeft": { color: "titleText" } } },
    "Closing.1CTA+1Contact": { placeholders: { "CTA.Center": { w: 9.0 }, "Contact.Bottom": { w: 9.0 } } },
  }),
}) as StylePreset;
