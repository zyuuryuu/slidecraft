/**
 * template-presets-executive.ts — エグゼクティブ「Executive」のプリセット（#596 → #837 で作り直し・純粋データ R2）。
 *
 * 経営層・意思決定向け: 結論先出し・1 枚 3 行。#822 の方向性「案 3 モダン・カード」。
 *  - 配色（2026-12-19 オーナー指摘「濃い青の背景が多い」を受けて用途で決めた）: 地はチャコール 141417、
 *    本文はひとまわり明るいカード 26262C に載せ、アクセントは金 E3A63A の 1 色（数値・結論・強調）。
 *    紺は使わない。金はカード上で 3:1 以上（大きな太字の数値。WCAG の大きい文字）。
 *  - 型: chrome "card"（本文の列ごとに角丸カード）。表紙・章扉・締めは地の上に金の細い線と円で構成。
 *  - レイアウト: 旧 13 枚を同じ順で先頭に残し（同点時の選択順と既存の受け皿を保つ）、オーナー方針
 *    （2026-12-19「パターンを盛りに盛れ」）で役割を足す。足した分は後ろに並べる。
 */
import type { StylePreset } from "./template-presets";


/** 表紙の文字の左端: 金の縦線（x=1.0〜1.08）の右。 */
const BESIDE_BAR = 1.4;
export const EXECUTIVE_PRESET: StylePreset = Object.freeze({
  name: "Executive",
  palette: Object.freeze({
    background: "141417", // チャコール（全スライドの地）
    canvas: "26262C", // 本文カードの地
    titleText: "FFFFFF",
    bodyText: "E8E6E1", // 温かみのある明るいグレー
    subtle: "B9B5AC",
    muted: "A39E95", // カードの明るい側（2F2F36）でも 4.5:1 以上
    accent: "E3A63A", // 金（高彩度の 1 色）
    accent2: "CFC9BC", // 比較の 2 つ目（彩度を落とし、accent を 1 色に保つ）
    emphasis: "E3A63A", // 大数字・Takeaway は accent と同じ色
  }),
  fonts: Object.freeze({ major: "Arial Black", minor: "Arial", majorEa: "Yu Gothic", minorEa: "Yu Gothic Medium" }),
  layouts: Object.freeze([
    // ── 旧 Executive（#597〜#822）の 13 枚・同じ順 ──
    "Title.1Title.Single", // 結論先出しの表紙（タイトル＋サブタイトルに 1 文の結論）
    "Statement.1Message.Single",
    "Content.1Body.Single",
    "Content.1Body.Single+1Callout", // 要約 1 枚（箇条 3 つ＋ Takeaway）
    "KPI.1Value.Single", // 巨大 KPI
    "KPI.3Value.Equal",
    "Compare.2Option.Versus",
    "Process.3Step.Sequential",
    "Column.2Body.Equal", // 2 列の本文（無いと 3 列枠に入り 1 列が空く）
    "Column.3Body.Equal", // 3 点要約（カード 3）
    "Section.1Title.Single", // タイトルだけのスライド（マーカー無しの章扉）
    // `<!-- section -->` の章扉: 書き出し時に materializeDerivedSlides が章一覧付きでこの名前に固定する
    // （deck-sections.ts）。無いと本文レイアウトに落ちる。
    "SectionNav.1TitleList.Single",
    "Closing.1Ask+1Decision", // Ask 締め（プリセット専用）
    // ── #837 で追加 ──
    "Title.1Title.Single+1Meta", // 表紙 2（日付・部署などの付記）
    "Title.1Title.Single+1Summary", // 表紙 3（右に要旨）
    "Summary.1Agenda.Single", // アジェンダ
    "Content.1Body.Single+1Notes",
    "Content.1Body.Single+1Source",
    "Content.1Body.Single+1Kicker",
    "Column.2Body.MainSub", // 主従 2 列（論点＋補足）
    "Summary.2Block.Equal",
    // Summary.3Block.Equal は入れない: 3 枚のカード（card マーカー）の選択が Column.3Body.Equal から移り、空の結論帯が出る（#837 で実測）
    "KPI.2Value.Equal",
    "KPI.4Value.Grid",
    "Process.4Step.Sequential",
    "Table.1Table.Single+1Source",
    "Table.1Table.Single+1Notes",
    "Chart.1Chart.Single",
    "Chart.1Chart.Single+1Analysis",
    "Chart.2Chart.Equal",
    "Quote.1Message.Single+1Attribution", // 引用（#872）
    "Media.1Body+1Image",
    "Closing.1Steps.Single+1Notes",
  ]),
  density: Object.freeze({ bodyPt: 20, marginIn: 1.0, maxBodyLines: 3, maxLineChars: 45 }),
  roomyBody: true,
  chrome: "card",
  // 面のグラデーション（2026-12-19 オーナー依頼）。表紙・章扉は右下に光だまりのある放射、本文の地は上から沈む線形、
  // カードは上辺をわずかに明るく（光が上から当たる）。
  surfaces: Object.freeze({
    dark: { radial: { cx: 0.78, cy: 0.72 }, stops: [{ pos: 0, color: "34343C" }, { pos: 45, color: "1B1B20" }, { pos: 100, color: "0D0D10" }] },
    content: { angle: 90, stops: [{ pos: 0, color: "1B1B20" }, { pos: 100, color: "0F0F12" }] },
    card: { angle: 90, stops: [{ pos: 0, color: "2F2F36" }, { pos: 100, color: "232328" }] },
  }),
  decos: Object.freeze({
    // 表紙: 左に金の縦線、右下に大きな円（カード色）と小さな金の円
    "Title.1Title.Single": [
      { x: 1.0, y: 1.5, w: 0.08, h: 4.0, color: "accent", gradient: { angle: 90, stops: [{ pos: 0, color: "F4C770" }, { pos: 100, color: "C98A26" }] } },
      { x: 9.3, y: 3.6, w: 5.6, h: 5.6, color: "canvas", shape: "ellipse", gradient: { radial: { cx: 0.35, cy: 0.3 }, stops: [{ pos: 0, color: "3A3A42" }, { pos: 100, color: "1E1E23" }] } },
      { x: 11.6, y: 2.9, w: 0.7, h: 0.7, color: "accent", shape: "ellipse", gradient: { radial: { cx: 0.35, cy: 0.3 }, stops: [{ pos: 0, color: "F4C770" }, { pos: 100, color: "C98A26" }] } },
    ],
    "Title.1Title.Single+1Meta": [{ x: 1.0, y: 1.2, w: 0.08, h: 4.0, color: "accent" }],
    "Title.1Title.Single+1Summary": [{ x: 1.0, y: 1.15, w: 0.08, h: 4.4, color: "accent" }],
    // 引用: カードの中、引用文の左に金の縦線
    "Quote.1Message.Single+1Attribution": [{ x: 1.75, y: 2.3, w: 0.08, h: 2.6, color: "accent", gradient: { angle: 90, stops: [{ pos: 0, color: "F4C770" }, { pos: 100, color: "C98A26" }] } }],
    "Statement.1Message.Single": [{ x: 1.0, y: 4.5, w: 1.0, h: 0.08, color: "accent" }],
    // 章扉: 右に大きなカード色の円＋金の円
    "Section.1Title.Single": [
      { x: 8.9, y: -1.4, w: 6.2, h: 6.2, color: "canvas", shape: "ellipse", gradient: { radial: { cx: 0.35, cy: 0.7 }, stops: [{ pos: 0, color: "3A3A42" }, { pos: 100, color: "1E1E23" }] } },
      { x: 9.4, y: 4.6, w: 1.1, h: 1.1, color: "accent", shape: "ellipse", gradient: { radial: { cx: 0.35, cy: 0.3 }, stops: [{ pos: 0, color: "F4C770" }, { pos: 100, color: "C98A26" }] } },
    ],
    "SectionNav.1TitleList.Single": [{ x: 11.1, y: 4.9, w: 3.6, h: 3.6, color: "canvas", shape: "ellipse", gradient: { radial: { cx: 0.35, cy: 0.3 }, stops: [{ pos: 0, color: "3A3A42" }, { pos: 100, color: "1E1E23" }] } }],
    "Closing.1Ask+1Decision": [{ x: 1.0, y: 0.75, w: 1.0, h: 0.08, color: "accent" }], // 見出し（y=1.0）の上
    "Closing.1Steps.Single+1Notes": [{ x: 1.0, y: 1.05, w: 1.0, h: 0.08, color: "accent" }],
  }),
  overrides: Object.freeze({
    "Title.1Title.Single": {
      placeholders: { "CategoryLabel.Top": { x: BESIDE_BAR }, "Title.Center": { x: BESIDE_BAR, w: 8.1 }, "Subtitle.Center": { x: BESIDE_BAR, w: 7.7 }, "Date.Bottom": { x: BESIDE_BAR }, "Footer.Bottom": { x: BESIDE_BAR } }, // 右下の円と重ならない幅
    },
    "Title.1Title.Single+1Meta": { placeholders: { "CategoryLabel.Top": { x: BESIDE_BAR }, "Title.Left": { x: BESIDE_BAR }, "Subtitle.Left": { x: BESIDE_BAR }, "Footer.Bottom": { x: BESIDE_BAR } } },
    "Title.1Title.Single+1Summary": { placeholders: { "CategoryLabel.Left": { x: BESIDE_BAR }, "Title.Left": { x: BESIDE_BAR }, "Subtitle.Left": { x: BESIDE_BAR }, "Date.Bottom": { x: BESIDE_BAR } } },
    // 引用: 縦線の右に引用文（表示用の大きさ＝本文倍率の対象外）。発言者は本文と同じ 20pt（14pt に倍率が掛かる）
    "Quote.1Message.Single+1Attribution": {
      placeholders: { "Quote.Center": { x: 2.1, y: 2.25, w: 9.5, h: 2.2, fontSize: 30 }, "Attribution.Bottom": { x: 2.1, y: 4.65, w: 9.5, h: 0.7, fontSize: 14, color: "subtle" } },
    },
    "Section.1Title.Single": { placeholders: { "Title.Center": { w: 7.6 }, "Description.Bottom": { w: 7.6 } } },
  }),
}) as StylePreset;
