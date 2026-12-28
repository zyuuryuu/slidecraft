/**
 * template-presets-campaign.ts — マーケ「Campaign」のプリセット（#598 → #840 で作り直し・純粋データ R2）。
 *
 * 画像が主役で文字は少なく、余白を大きく取る（芸術／ポートフォリオの観点を吸収・#580 段 3）。
 * #822 の方向性「案 1 エディトリアル」。
 *  - 配色（2026-12-19 オーナー指摘「濃い青の背景が多い」を受けて用途で決めた）: 地は生成り FBF9F5→F2ECE3 の斜めのグラデーション（紙の質感）、
 *    アクセントはトープ 806650 の 1 色（罫線・カテゴリ・色面の章扉）、本文はグレー、見出し・大数字は墨色。
 *  - 型: chrome "editorial"（帯なし。見出しの下に短いトープの罫線、下端に細いフッター罫線）。
 *  - 書体: 見出しは明朝／セリフ（Georgia ＋ 游明朝）、本文はゴシック（Segoe UI ＋ 游ゴシック Medium。Light は PowerPoint で細すぎた）。
 *  - 密度: 本文 16pt・行間広め（#977）・左右 1.2in・ヘッダ帯なし（flatContent）。
 *  - レイアウト: 旧 13 枚を同じ順で先頭に残し（同点時の選択順と既存の受け皿を保つ）、オーナー方針
 *    （2026-12-19「パターンを盛りに盛れ」）で役割を足す。色面の章扉は SectionNav より前（タイトルだけの
 *    スライドは同点で先に並ぶ方が選ばれる）。
 */
import type { StylePreset } from "./template-presets";

export const CAMPAIGN_PRESET: StylePreset = Object.freeze({
  name: "マーケ Campaign",
  palette: Object.freeze({
    background: "FBF9F5", // 生成り（全スライドの地。面のグラデーションの明るい側＝読み戻しの地の色）
    canvas: "FBF9F5",
    titleText: "1F1E1C", // 墨
    bodyText: "4A4846",
    subtle: "66625D",
    muted: "6E6963", // 紙のグラデーションの濃い側（F2ECE3）でも 4.5:1 以上
    accent: "806650", // トープ（罫線・カテゴリ・色面の章扉の地）。割り当て案 8A6F55 を地に対し 4.5:1 以上へ一段暗く（4.82:1）
    accent2: "5F6E68", // 比較の 2 つ目（灰緑。紙の上で 4.5:1 以上）
    emphasis: "1F1E1C", // 大数字は墨色
  }),
  fonts: Object.freeze({ major: "Georgia", minor: "Segoe UI", majorEa: "Yu Mincho", minorEa: "Yu Gothic Medium" }),
  layouts: Object.freeze([
    // ── 旧 Campaign（#598〜#822）の 13 枚・同じ順 ──
    "Title.1Title.Single",
    "Statement.1Message.Single",
    "Content.1Body.Single",
    "Column.2Body.Equal",
    "Image.FullBleed+1Caption",
    "Media.1Caption+1Image",
    "Gallery.2Image.Equal",
    "Gallery.4Image.Grid",
    "KPI.3Value.Equal",
    "Process.3Step.Sequential",
    "Section.1Title.ColorField",
    "SectionNav.1TitleList.Single",
    "Closing.1Notes.Bottom",
    // ── #840 で追加 ──
    "Title.1Title.Single+1Meta",
    "Title.1Title.Single+1Summary",
    "Summary.1Agenda.Single",
    "Content.1Body.Single+1Notes",
    "Content.1Body.Single+1Source",
    "Content.1Body.Single+1Kicker",
    "Column.2Body.MainSub",
    "Column.3Body.Equal",
    "KPI.1Value.Single",
    "KPI.2Value.Equal",
    "KPI.4Value.Grid",
    "Process.4Step.Sequential",
    "Compare.2Option.Versus",
    "Quote.1Message.Single+1Attribution",
    // Media.1Body+1Image は入れない: キャプション＋画像のスライドの選択が Media.1Caption+1Image から移る（#840 で実測）
    "Table.1Table.Single+1Source",
    "Chart.1Chart.Single",
    "Chart.1Chart.Single+1Analysis",
    "Chart.2Chart.Equal",
  ]),
  density: Object.freeze({ bodyPt: 16, marginIn: 1.2 }),
  flatContent: true,
  roomyBody: true,
  chrome: "editorial",
  // 面のグラデーション（2026-12-19 オーナー依頼）。紙のような生成りの濃淡と、トープの面の上から下への沈み。
  surfaces: Object.freeze({
    light: { angle: 60, stops: [{ pos: 0, color: "canvas" }, { pos: 100, color: "F2ECE3" }] },
    dark: { angle: 60, stops: [{ pos: 0, color: "canvas" }, { pos: 100, color: "F2ECE3" }] },
    accent: { angle: 90, stops: [{ pos: 0, color: "accent" }, { pos: 100, color: "6A5340" }] },
  }),
  decos: Object.freeze({
    // 表紙: 右にトープの縦長の面（写真を置く場所の示唆）と細い罫線
    "Title.1Title.Single": [
      { x: 9.6, y: 0, w: 3.733, h: 7.5, color: "accent", gradient: { angle: 90, stops: [{ pos: 0, color: "accent" }, { pos: 100, color: "6A5340" }] } },
      { x: 1.2, y: 1.2, w: 0.55, h: 0.06, color: "accent" },
    ],
    "Title.1Title.Single+1Meta": [{ x: 1.2, y: 1.0, w: 0.55, h: 0.06, color: "accent" }],
    "Statement.1Message.Single": [{ x: 1.2, y: 1.2, w: 0.55, h: 0.06, color: "accent" }],
    "Quote.1Message.Single+1Attribution": [{ x: 1.2, y: 1.75, w: 0.06, h: 2.6, color: "accent" }],
    "SectionNav.1TitleList.Single": [{ x: 9.6, y: 0, w: 3.733, h: 7.5, color: "accent", gradient: { angle: 90, stops: [{ pos: 0, color: "accent" }, { pos: 100, color: "6A5340" }] } }],
  }),
  overrides: Object.freeze({
    "Title.1Title.Single": {
      placeholders: { "CategoryLabel.Top": { w: 7.6 }, "Title.Center": { w: 7.8 }, "Subtitle.Center": { w: 7.6 }, "Date.Bottom": { w: 7.6 } },
    },
    "SectionNav.1TitleList.Single": { placeholders: { "ChapterList.Bottom": { w: 7.6 } } },
    "Image.FullBleed+1Caption": { placeholders: { "Caption.BottomLeft": { fontSize: 16 } } }, // 写真の上の作品名は小さく
    // 見出しの書体（Georgia）は数字の幅が広い。3 列の幅をそろえて広げ、「1,860件」を 1 行に入れる
    "KPI.3Value.Equal": { placeholders: { Value1: { x: 1.2, w: 3.5 }, Label1: { x: 1.2, w: 3.5 }, Value2: { x: 4.92, w: 3.5 }, Label2: { x: 4.92, w: 3.5 }, Value3: { x: 8.63, w: 3.5 }, Label3: { x: 8.63, w: 3.5 } } },
  }),
}) as StylePreset;
