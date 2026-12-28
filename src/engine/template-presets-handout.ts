/**
 * template-presets-handout.ts — 配布資料「公文書高密度」のプリセット（#842 で手作りの .pptx から作り直し・純粋データ R2）。
 *
 * 印刷して配る高密度の資料。#822 の方向性「案 1 エディトリアル」。
 *  - 配色（2026-12-19 オーナー指摘「濃い青の背景が多い」を受けて用途で決めた）: 白→ごく淡い緑灰のグラデーションの地に、
 *    深緑 1E6B52 の 1 色（罫線・ラベル・章扉の地。白地で 6.4:1）。見出しは墨、本文は濃いグレー。
 *  - 型: chrome "editorial"（帯なしで本文の面積を確保。見出しの下に短い緑の罫線、下端に細いフッター罫線）。
 *  - 表紙は二重罫の枠（公文書の体裁）。資料番号・日付は表紙 2（+1Meta）の右の枠に入る。
 *  - 密度: 本文 14pt・左右 0.6in（同梱の中でいちばん詰まった組み。12pt は、普通の量の原稿だと小さく下が大きく空いた）。2 列は等幅（Column.2Body.Equal）と主従（MainSub＝旧 03_サマリと詳細）の両方を持つ。
 *  - 旧手作り版（13 レイアウト・番号つきの日本語名）の役割はすべて受け皿を残す。旧名→新名の対応は
 *    tests/handout-redesign-842.test.ts の LEGACY_NAMES。旧版は tests/fixtures/templates に「旧手作り」として残す。
 */
import type { StylePreset } from "./template-presets";
import type { LayoutDecoDef } from "./template-layout-library";

const IN_FRAME = 1.0;

/** 二重罫の枠（外 0.3in・内 0.42in の内側に、太さ 0.035in / 0.012in の線を 4 辺ずつ）。 */
function frame(inset: number, t: number): LayoutDecoDef[] {
  const W = 13.333, H = 7.5;
  return [
    { x: inset, y: inset, w: W - 2 * inset, h: t, color: "accent" },
    { x: inset, y: H - inset - t, w: W - 2 * inset, h: t, color: "accent" },
    { x: inset, y: inset, w: t, h: H - 2 * inset, color: "accent" },
    { x: W - inset - t, y: inset, w: t, h: H - 2 * inset, color: "accent" },
  ];
}
const DOUBLE_FRAME: LayoutDecoDef[] = [...frame(0.3, 0.035), ...frame(0.42, 0.012)];

export const HANDOUT_PRESET: StylePreset = Object.freeze({
  name: "配布資料 公文書高密度",
  palette: Object.freeze({
    background: "FFFFFF", // 白（表紙・ステートメントも同じ地＝印刷向け）
    canvas: "FFFFFF",
    titleText: "1C2421", // 墨
    bodyText: "2B3330",
    subtle: "47524E",
    muted: "5E6B66", // 地のグラデーションの濃い側（F4F7F5）でも 4.5:1 以上
    accent: "1E6B52", // 深緑（罫線・ラベル・章扉の地）
    accent2: "8A5A1E", // 比較の 2 つ目（焦げ茶）
    emphasis: "1E6B52",
  }),
  fonts: Object.freeze({ major: "Yu Gothic", minor: "Yu Gothic Medium", minorEa: "Yu Gothic Medium" }),
  layouts: Object.freeze([
    // ── 旧手作り版の役割（旧名は LEGACY_NAMES）──
    "Title.1Title.Single", // 00_表紙
    "Section.1Title.ColorField", // 01_章扉（深緑の地）
    "Column.3Body.Equal", // 02_本文（３ブロック）
    "Column.2Body.Equal", // 2 列の本文は等幅が先（主従の幅の差は、読み手に意味があるように見える）
    "Column.2Body.MainSub", // 03_サマリと詳細
    "Media.1Body+1Image", // 04_図＋説明
    "Table.1Table.Single+1Source", // 05_比較表
    "Closing.1Steps.Single+1Notes", // 06_まとめ
    "Content.1Body.Single", // 07_コード／ログ
    "Summary.1Agenda.Single", // 08_目次
    "KPI.3Value.Equal", // 09_KPIハイライト
    "Summary.3Block.Equal", // 10_カード3列
    "Process.4Step.Sequential", // 11_プロセス
    "Compare.2Option.Versus", // 12_論点と対応
    // `<!-- section -->` の章扉（章一覧つき）。無いと本文レイアウトに落ちる
    "SectionNav.1TitleList.Single",
    // ── 追加 ──（等幅の 2 列は #842 の要件）
    "Title.1Title.Single+1Meta",
    "Statement.1Message.Single",
    "Content.1Body.Single+1Notes",
    "Content.1Body.Single+1Source",
    "Content.1Body.Single+1Callout",
    "Content.1Body.Single+1Kicker",
    "Summary.2Block.Equal",
    "KPI.1Value.Single",
    "KPI.2Value.Equal",
    "KPI.4Value.Grid",
    "Process.3Step.Sequential",
    "Table.1Table.Single+1Notes",
    "Chart.1Chart.Single",
    "Chart.1Chart.Single+1Analysis",
    "Chart.2Chart.Equal",
    "Quote.1Message.Single+1Attribution",
  ]),
  density: Object.freeze({ bodyPt: 14, marginIn: 0.6 }),
  roomyBody: true,
  flatContent: true,
  chrome: "editorial",
  // 面のグラデーション（2026-12-19 オーナー依頼）。白から下へごく淡い緑灰（印刷でも汚れない濃さ）、緑の面は上から下へ深く。
  surfaces: Object.freeze({
    light: { angle: 90, stops: [{ pos: 0, color: "canvas" }, { pos: 100, color: "F4F7F5" }] },
    dark: { angle: 90, stops: [{ pos: 0, color: "canvas" }, { pos: 100, color: "F4F7F5" }] },
    accent: { angle: 90, stops: [{ pos: 0, color: "accent" }, { pos: 100, color: "154D3B" }] },
  }),
  decos: Object.freeze({
    "Title.1Title.Single": DOUBLE_FRAME,
    "Title.1Title.Single+1Meta": DOUBLE_FRAME,
    "Statement.1Message.Single": [{ x: 0.6, y: 4.5, w: 0.7, h: 0.06, color: "accent" }],
    "Quote.1Message.Single+1Attribution": [{ x: 0.6, y: 2.0, w: 0.06, h: 3.6, color: "accent" }],
  }),
  // 表紙の文字は、二重の枠の内側に余白を取って置く
  overrides: Object.freeze({
    "Title.1Title.Single": { placeholders: { "CategoryLabel.Top": { x: IN_FRAME }, "Title.Center": { x: IN_FRAME, w: 11.3 }, "Subtitle.Center": { x: IN_FRAME, w: 11.3 }, "Date.Bottom": { x: IN_FRAME }, "Footer.Bottom": { x: IN_FRAME } } },
    "Title.1Title.Single+1Meta": { placeholders: { "CategoryLabel.Top": { x: IN_FRAME }, "Title.Left": { x: IN_FRAME }, "Subtitle.Left": { x: IN_FRAME }, "Footer.Bottom": { x: IN_FRAME } } },
  }),
}) as StylePreset;
