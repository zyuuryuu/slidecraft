/**
 * template-presets-techreport.ts — 技術報告「スタンダード水色」のプリセット（#841 で手作りの .pptx から作り直し・純粋データ R2）。
 *
 * 既定のテンプレート。報告・説明資料の主力で、本文・図・表の面積を最大にする。#822 の方向性「案 1 エディトリアル」。
 *  - 配色（2026-12-19 オーナー指摘「濃い青の背景が多い」を受けて用途で決めた。青を使うのはこのテンプレだけ）:
 *    地は白→ごく淡い青灰のグラデーション、アクセントは明るい青 0B6FB0 の 1 色（白地の小さな文字でも 4.5:1 以上。
 *    割り当て案 0E7CC1 はちょうど 4.5:1 で、グラデーションの濃い側で割るため一段深く）。見出しは墨に近い紺灰、本文はグレー。
 *  - 型: chrome "editorial"（帯なし。見出しの下に短い青の罫線、下端に細いフッター罫線）。
 *  - 表紙は白地の右に青の縦長の面と点の並び。章扉は青の地、番号つきの章扉は大きな章番号。
 *  - 旧手作り版（13 レイアウト・番号つきの日本語名）の役割はすべて受け皿を残す。旧名→新名の対応は
 *    tests/techreport-redesign-841.test.ts の LEGACY_NAMES（旧名で指定した原稿は unknown-layout-pin で案内し、
 *    自動選択に落ちる）。旧版は tests/fixtures/templates に「旧手作り」として残し、手作りテンプレのテストに使う。
 */
import type { StylePreset } from "./template-presets";
import type { LayoutDecoDef } from "./template-layout-library";
import { MASTER_BODY_PT } from "./template-writer";

/** 表紙の右の面に並べる点（4 列 × 6 行・白）。 */
const DOTS: LayoutDecoDef[] = Array.from({ length: 24 }, (_, i) => ({
  x: 10.35 + (i % 4) * 0.42, y: 4.1 + Math.floor(i / 4) * 0.42, w: 0.08, h: 0.08, color: "canvas" as const, shape: "ellipse" as const,
}));

const BLUE_PANEL = { angle: 90, stops: [{ pos: 0, color: "0E7CC1" }, { pos: 100, color: "085A8F" }] };

export const TECHREPORT_PRESET: StylePreset = Object.freeze({
  name: "技術報告 スタンダード水色",
  palette: Object.freeze({
    background: "FFFFFF", // 白（表紙・ステートメント・締めも同じ地＝文字中心）
    canvas: "FFFFFF",
    titleText: "1A2330", // 墨に近い紺灰（見出し・大数字）
    bodyText: "2E3A46",
    subtle: "4F5D6B",
    muted: "5E6E7D", // 地のグラデーションの濃い側（F3F7FA）でも 4.5:1 以上
    accent: "0B6FB0", // 明るい青（罫線・ラベル・章扉の地）
    accent2: "2F7D5B", // 比較の 2 つ目（緑。地の上で 4.5:1 以上）
    emphasis: "0B6FB0", // 大数字は青
  }),
  fonts: Object.freeze({ major: "Yu Gothic", minor: "Yu Gothic" }),
  layouts: Object.freeze([
    // ── 旧手作り版の役割（旧名は LEGACY_NAMES）──
    "Title.1Title.Single", // 00_表紙
    "Content.1Body.Single", // 02_本文（1カラム）・07_コード／ログ
    "Section.1Title.ColorField", // 01_章扉（青の地）
    "Column.2Body.Equal", // 03_本文（2カラム）
    "Closing.1Steps.Single+1Notes", // 06_まとめ
    "Table.1Table.Single+1Source", // 05_比較表
    "Compare.2Option.Versus", // 12_課題と対策
    "Media.1Body+1Image", // 04_図＋説明
    "Process.4Step.Sequential", // 11_プロセス
    "Summary.3Block.Equal", // 10_カード3列
    "KPI.3Value.Equal", // 09_KPIハイライト
    "Summary.1Agenda.Single", // 08_目次
    // `<!-- section -->` の章扉（章一覧つき）。無いと本文レイアウトに落ちる
    "SectionNav.1TitleList.Single",
    // ── 追加 ──
    "Title.1Title.Single+1Meta",
    "Statement.1Message.Single",
    "Content.1Body.Single+1Notes",
    "Content.1Body.Single+1Source",
    "Content.1Body.Single+1Callout",
    "Content.1Body.Single+1Kicker",
    "Column.2Body.MainSub",
    "Column.3Body.Equal",
    "Summary.2Block.Equal",
    "KPI.1Value.Single",
    "KPI.2Value.Equal",
    "KPI.4Value.Grid",
    "Process.3Step.Sequential",
    "Media.1Caption+1Image",
    "Gallery.2Image.Equal",
    "Table.1Table.Single+1Notes",
    "Chart.1Chart.Single",
    "Chart.1Chart.Single+1Analysis",
    "Chart.2Chart.Equal",
    "Quote.1Message.Single+1Attribution",
    "Title.1Title.Single+1Summary",
  ]),
  density: Object.freeze({ bodyPt: MASTER_BODY_PT, marginIn: 0.8 }),
  flatContent: true,
  chrome: "editorial",
  // 面のグラデーション（2026-12-19 オーナー依頼）。白から下へごく淡い青灰、青の面は上から下へ深く。
  surfaces: Object.freeze({
    light: { angle: 90, stops: [{ pos: 0, color: "canvas" }, { pos: 100, color: "F3F7FA" }] },
    dark: { angle: 90, stops: [{ pos: 0, color: "canvas" }, { pos: 100, color: "F3F7FA" }] },
    accent: { angle: 90, stops: [{ pos: 0, color: "accent" }, { pos: 100, color: "085A8F" }] },
  }),
  decos: Object.freeze({
    // 表紙: 右に青の縦長の面と白の点の並び、タイトルの上に短い青の罫線
    "Title.1Title.Single": [
      { x: 9.9, y: 0, w: 3.433, h: 7.5, color: "accent", gradient: BLUE_PANEL },
      ...DOTS,
      { x: 0.8, y: 1.2, w: 0.7, h: 0.07, color: "accent" },
    ],
    "Title.1Title.Single+1Meta": [{ x: 0.8, y: 1.0, w: 0.7, h: 0.07, color: "accent" }],
    "Statement.1Message.Single": [{ x: 0.8, y: 1.2, w: 0.7, h: 0.07, color: "accent" }],
    "Quote.1Message.Single+1Attribution": [{ x: 0.8, y: 1.75, w: 0.07, h: 2.6, color: "accent" }],
    // 章扉（青の地）: 右下に淡い光の円
    "Section.1Title.ColorField": [
      { x: 9.2, y: 3.4, w: 5.6, h: 5.6, color: "accent", shape: "ellipse", gradient: { radial: { cx: 0.35, cy: 0.3 }, stops: [{ pos: 0, color: "2B8FD0" }, { pos: 100, color: "0B6FB0" }] } },
    ],
    "SectionNav.1TitleList.Single": [{ x: 9.9, y: 0, w: 3.433, h: 7.5, color: "accent", gradient: BLUE_PANEL }],
  }),
  overrides: Object.freeze({
    "Title.1Title.Single": {
      placeholders: { "CategoryLabel.Top": { w: 8.4 }, "Title.Center": { w: 8.6 }, "Subtitle.Center": { w: 8.4 }, "Date.Bottom": { w: 8.4 } },
    },
    "Section.1Title.ColorField": { placeholders: { "Title.Center": { w: 7.8 }, "Subtitle.Center": { w: 7.8 } } }, // 右下の円の手前で折り返す
    "SectionNav.1TitleList.Single": { placeholders: { "ChapterList.Bottom": { w: 8.4 } } },
  }),
}) as StylePreset;
