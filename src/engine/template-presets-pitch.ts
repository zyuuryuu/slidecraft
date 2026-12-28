/**
 * template-presets-pitch.ts — セールスピッチ「Pitch」のプリセット（#595 → #838 で作り直し・純粋データ R2）。
 *
 * 提案・ピッチ用: 1 枚 1 メッセージ（目安 3 行・60 字以下）。#822 の方向性「案 2 ボールド・グラフィック」。
 *  - 配色（2026-12-19 オーナー指摘「濃い青の背景が多い」を受けて用途で決めた）: 地はワイン（提案の温かさ）、
 *    アクセントは橙（数値・ラベル）。accent / emphasis は白地で 3:1 以上（大きな太字の数値。WCAG の大きい文字）。
 *  - 型: chrome "sidebar"（左にワインの色帯、見出しは帯の中。本文は帯の右）。
 *  - 表紙は右に橙の平行四辺形、章扉は橙の地に大きな円、締めは右下に円（装飾と文字が重ならないよう枠を狭める）。
 *  - レイアウト: 旧 16 枚を同じ順で先頭に残し（同点時の選択順と既存の受け皿を保つ）、オーナー方針
 *    （2026-12-19「パターンを盛りに盛れ」）で役割を足して 35 枚（本文の枠が無く表が描かれない Compare.1Matrix.Single は入れない）。足した分は後ろに並べる。
 */
import type { StylePreset } from "./template-presets";

const COVER_TEXT_W = 7.0; // 表紙の文字の幅。平行四辺形は上辺が右へ 1.36in ずれる（adj 既定 25%）ので、y≈2〜4.5 の左端は x≈8.5 以上＝1.2+7.0 と重ならない

export const PITCH_PRESET: StylePreset = Object.freeze({
  name: "セールスピッチ Pitch",
  palette: Object.freeze({
    background: "5B1F3A", // ワイン（表紙・章扉・締めの地／本文スライドの左の色帯）
    canvas: "FFFFFF",
    titleText: "FFFFFF",
    bodyText: "2A1E24",
    subtle: "EBDCE2", // ワインの上の補助文字
    muted: "6E5F66",
    accent: "C4461A", // 焼けた橙。白地の小さな文字も橙の地の白文字も 4.5:1 以上（白 4.96:1）
    accent2: "8A3B5C", // 比較の 2 つ目
    emphasis: "C4461A",
  }),
  fonts: Object.freeze({ major: "Yu Gothic", minor: "Yu Gothic Medium", minorEa: "Yu Gothic Medium" }),
  layouts: Object.freeze([
    // ── 旧 Pitch（#595〜#822）の 16 枚・同じ順 ──
    "Title.1Title.Single",
    "Statement.1Message.Single",
    "Content.1Body.Single",
    "Content.1Body.Single+1Callout",
    "Column.3Body.Equal",
    "Summary.3Block.Equal",
    "KPI.1Value.Single",
    "KPI.3Value.Equal",
    "KPI.4Value.Grid",
    "Compare.2Option.Versus",
    "Process.4Step.Sequential",
    "Media.1Body+1Image",
    "Quote.1Message.Single+1Attribution",
    "Table.1Table.Single+1Source",
    "Closing.1CTA+1Contact",
    "Column.2Body.Equal",
    // ── #838 で追加（19 枚）──
    "Title.1Title.Single+1Summary", // 表紙 2（右に要約）
    "Summary.1Agenda.Single", // アジェンダ
    "Section.1Title.Single", // 章扉（タイトルだけのスライド）
    "SectionNav.1TitleList.Single", // `<!-- section -->` の章扉（章一覧つき）
    "Content.1Body.Single+1Notes",
    "Content.1Body.Single+1Source",
    "Column.2Body.MainSub",
    "Summary.2Block.Equal",
    "KPI.2Value.Equal",
    "Process.3Step.Sequential",
    "Table.1Table.Single+1Notes",
    "Chart.1Chart.Single",
    "Chart.1Chart.Single+1Analysis",
    "Chart.2Chart.Equal",
    "Image.FullBleed+1Caption",
    "Gallery.2Image.Equal",
    "Gallery.4Image.Grid",
    "Closing.1Steps.Single+1Notes",
    "Content.1Body.Single+1Kicker",
  ]),
  density: Object.freeze({ bodyPt: 18, marginIn: 0.8 }),
  roomyBody: true,
  chrome: "sidebar",
  // 面のグラデーション（2026-12-19 オーナー依頼）。ワインは左上を明るく右下へ沈め、橙は光が当たる向きに明るく。
  surfaces: Object.freeze({
    dark: { angle: 45, stops: [{ pos: 0, color: "7A2A4E" }, { pos: 55, color: "background" }, { pos: 100, color: "3E1427" }] },
    panel: { angle: 90, stops: [{ pos: 0, color: "6E2648" }, { pos: 100, color: "48172F" }] },
    accent: { angle: 45, stops: [{ pos: 0, color: "accent" }, { pos: 100, color: "9E3612" }] }, // 白文字が読める範囲で沈める（最も明るい点＝accent）
    light: { angle: 90, stops: [{ pos: 0, color: "FFFFFF" }, { pos: 70, color: "FFFFFF" }, { pos: 100, color: "FCF7F9" }] },
  }),
  decos: Object.freeze({
    "Title.1Title.Single": [{ x: 7.9, y: 0, w: 5.433, h: 7.5, color: "accent", shape: "parallelogram", gradient: { angle: 110, stops: [{ pos: 0, color: "F28A40" }, { pos: 100, color: "C9481A" }] } }],
    "Title.1Title.Single+1Summary": [{ x: 1.2, y: 1.15, w: 0.9, h: 0.09, color: "accent" }],
    "Statement.1Message.Single": [{ x: 1.2, y: 1.15, w: 0.9, h: 0.1, color: "accent" }],
    "Section.1Title.Single": [{ x: 8.4, y: -1.6, w: 6.6, h: 6.6, color: "background", shape: "ellipse", gradient: { radial: { cx: 0.3, cy: 0.7 }, stops: [{ pos: 0, color: "7A2A4E" }, { pos: 100, color: "3E1427" }] } }],
    "SectionNav.1TitleList.Single": [{ x: 10.6, y: 4.4, w: 4.2, h: 4.2, color: "accent", shape: "ellipse", gradient: { radial: { cx: 0.3, cy: 0.3 }, stops: [{ pos: 0, color: "F28A40" }, { pos: 100, color: "C9481A" }] } }],
    "Closing.1CTA+1Contact": [{ x: 10.4, y: 4.6, w: 4.2, h: 4.2, color: "accent", shape: "ellipse", gradient: { radial: { cx: 0.3, cy: 0.3 }, stops: [{ pos: 0, color: "F28A40" }, { pos: 100, color: "C9481A" }] } }],
    "Closing.1Steps.Single+1Notes": [{ x: 1.2, y: 1.05, w: 0.9, h: 0.09, color: "accent" }],
  }),
  overrides: Object.freeze({
    "Title.1Title.Single": {
      placeholders: {
        "CategoryLabel.Top": { w: COVER_TEXT_W, color: "subtle" }, // 橙の地の隣で橙の文字は沈むため薄色に
        // 幅を斜めの帯の手前に絞るので 36pt・高さ 1.9in で 2 行まで（3 行で副題に重なった・実測）
        "Title.Center": { w: COVER_TEXT_W, y: 2.05, h: 1.9, fontSize: 36 },
        "Subtitle.Center": { w: COVER_TEXT_W, y: 4.15 },
        "Date.Bottom": { w: 6.6 }, // 下ほど帯が左へ寄る（y=6.0 で x≈8.17）
      },
    },
    "Section.1Title.Single": {
      bg: "accent", // 橙の地＋ワインの円
      placeholders: { "SectionLabel.Top": { w: 6.8, color: "titleText" }, "Title.Center": { w: 6.8 }, "Description.Bottom": { w: 6.8, color: "titleText" } },
    },
    "SectionNav.1TitleList.Single": { placeholders: { "ChapterList.Bottom": { w: 9.0 } } },
    // 表紙 2: 内蔵定義の要約は本文色（墨）・ラベルは accent で、ワインの地では読めない（比 1.3:1・3.1:1）。薄色に
    "Title.1Title.Single+1Summary": { placeholders: { "CategoryLabel.Left": { color: "subtle" }, "Summary.Right": { color: "subtle" } } },
    // 全面画像: 内蔵定義は地＝titleText・文字＝canvas（titleText が墨の Campaign 向け）。Pitch は titleText が白なので
    // 白地に白文字になる。地をワイン、文字を白にする（#715 のキャプションの帯も地の色＝ワインになる）。
    "Image.FullBleed+1Caption": { bg: "background", placeholders: { "Caption.BottomLeft": { color: "titleText" } } },
    "Closing.1CTA+1Contact": { placeholders: { "CTA.Center": { w: 9.0 }, "Contact.Bottom": { w: 9.0 } } },
  }),
}) as StylePreset;

