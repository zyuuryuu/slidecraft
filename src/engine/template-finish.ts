/**
 * template-finish.ts — 同梱テンプレートの仕上げ（揃え・強弱・区切り）。LayoutDef → LayoutDef の純粋変換（R2）。
 *
 * 内蔵レイアウト（template-layout-library）の座標は出自の違う枠を寄せ集めたもので、列の幅やすき間、表の左端が
 * レイアウトごとに違っていた。デザインの型（template-chrome）を持つ同梱テンプレートだけ、ここで整える。型の無い
 * テンプレート（作成 UI の既定・REPORT_PRESET）は通らないので、出力は変わらない。
 *
 *  1. refineGeometry（型を掛ける前）: 本文域を 1 つの幅（左右 0.8in）にそろえ、列は等幅・等間隔に割り直す。数値・結論・
 *     引用・目次は大きくし、題名と副題、数値とラベルのように組で読む枠は隣り合わせる。
 *  2. withPanels（型を掛けた後）: 比較・カード・結論を、枠の外接矩形に合わせた淡い面に載せ、文字を面の内側へ寄せる。
 *     数値には上の線を引く。列の間に縦線は引かない（図を文の下へ置き直すスライドで、線が図を横切る）。位置は枠から求めるので、余白や型が変わっても線がずれない。
 *  3. flushText（最後）: 左右の内側の余白（PowerPoint の既定 0.1in）を 0 にして、題名・線・本文・表・図の左端を 1 本に
 *     そろえる。
 *
 * 枠の名前・idx・type・役割は変えない（束縛と catalog はそのまま）。
 */
import type { BodySpacing, LayoutDecoDef, LayoutDef, LayoutPhDef, PaletteKey } from "./template-layout-library";
import { mix } from "./table-colors";
import { contrastRatio } from "./layout-block-paint";

const LEFT = 0.8;
const CONTENT_W = 11.733; // スライド幅 13.333 − 左右 0.8
const TOP = 1.55;
const BOTTOM = 6.85;
const FULL = { x: LEFT, w: CONTENT_W };
const HERO = { x: LEFT, w: 10.2 };
const TIGHT: BodySpacing = Object.freeze({ line: 1, paragraph: 0 });

const LABEL_ROOM = 0.4; // 比較の見出しの上に「Before / After」の札が入る高さ

type Patch = Partial<Pick<LayoutPhDef, "x" | "y" | "w" | "h" | "fontSize" | "color" | "bold" | "align" | "anchor" | "spacing">>;
type Patches = Record<string, Patch>;

/** `weights` の比で割った列（すき間 `gap`）の x と w。 */
function columns(weights: readonly number[], gap: number): Array<{ x: number; w: number }> {
  const unit = (CONTENT_W - gap * (weights.length - 1)) / weights.reduce((a, b) => a + b, 0);
  let x = LEFT;
  return weights.map((k) => {
    const col = { x, w: unit * k };
    x += col.w + gap;
    return col;
  });
}

const BODY = { y: TOP, h: BOTTOM - TOP };
const HALF = columns([1, 1], 0.7);
const THIRD = columns([1, 1, 1], 0.6);
const FIGURES = columns([1, 1, 1], 0.4); // 数値 3 つ: 「1,860件」が幅の広い見出し書体でも 1 行に入る
const MAIN_SUB = columns([2, 1], 0.7);
const TEXT_IMAGE = columns([2, 3], 0.6);
const VERSUS = columns([1, 1], 1.1); // 導入前→導入後の矢印が入る幅
const CARDS = columns([1, 1, 1], 0.35);

/** 図・グラフの枠に文章が入ったときも、ほかの本文と同じ体裁で読ませる（中央寄せの灰色の箇条書きにしない）。 */
const READING: Patch = { align: "l", color: "bodyText" };

/** 数値 1 組: 値の下端とラベルの上端を隣り合わせる。 */
const kpi = (col: { x: number; w: number }, value: string, label: string, y: number, valueH: number, labelH: number, fontSize: number): Patches => ({
  [value]: { ...col, y, h: valueH, fontSize, align: "l", anchor: "b" },
  [label]: { ...col, y: y + valueH, h: labelH, align: "l", fontSize: 14 },
});

const MAIN_SUB_BODY = (main: string, sub: string, extra: Patch = {}): Patches => ({
  [main]: { ...MAIN_SUB[0], ...BODY, ...extra },
  [sub]: { ...MAIN_SUB[1], ...BODY },
});

const GEOMETRY: Readonly<Record<string, Patches>> = {
  "Title.1Title.Single": {
    "CategoryLabel.Top": { x: LEFT, y: 1.2 },
    "Title.Center": { x: LEFT, y: 1.95, h: 1.8, anchor: "b" },
    "Subtitle.Center": { x: LEFT, y: 3.95 },
    "Date.Bottom": { x: LEFT },
    "Footer.Bottom": { x: LEFT },
  },
  "Title.1Title.Single+1Meta": {
    "CategoryLabel.Top": { x: LEFT }, "Title.Left": { x: LEFT, w: 7.4, anchor: "b" }, "Subtitle.Left": { x: LEFT }, "Footer.Bottom": { x: LEFT },
  },
  "Title.1Title.Single+1Summary": {
    "CategoryLabel.Left": { x: LEFT }, "Title.Left": { x: LEFT, w: 6.4, anchor: "b" }, "Subtitle.Left": { x: LEFT }, "Date.Bottom": { x: LEFT },
  },
  "Statement.1Message.Single": {
    "Message.Center": { ...FULL, y: 1.3, h: 2.95, fontSize: 44, anchor: "b" },
    "Supporting.Bottom": { ...FULL, y: 4.85, h: 1.2 },
  },
  "Section.1Title.Single": { "SectionLabel.Top": { x: LEFT }, "Title.Center": { x: LEFT, anchor: "b" }, "Description.Bottom": { x: LEFT, y: 4.25 } },
  "Section.1Title.ColorField": { "Title.Center": { x: LEFT, y: 2.2, h: 1.9, bold: true, anchor: "b" }, "Subtitle.Center": { x: LEFT } },
  "SectionNav.1TitleList.Single": { "Title.Top": { x: LEFT }, "Subtitle.Top": { x: LEFT }, "ChapterList.Bottom": { x: LEFT, y: 3.3, h: 3.6 } },
  "Closing.1Steps.Single+1Notes": { "Title.Left": { ...FULL }, "ActionSteps.Left": { x: LEFT, y: 2.35, w: 7.4, h: 4.4 }, "Notes.Right": { y: 2.35, h: 4.4 } },
  "Closing.1CTA+1Contact": { "SlideTitle.Header": { x: LEFT }, "CTA.Center": { x: LEFT }, "Contact.Bottom": { x: LEFT } },
  "Closing.1Ask+1Decision": { "SlideTitle.Header": { x: LEFT }, "Ask.Center": { x: LEFT }, "Decision.Bottom": { x: LEFT } },
  "Closing.1Notes.Bottom": { "Title.Left": { x: LEFT, bold: true }, "Notes.Bottom": { x: LEFT } },
  "Summary.1Agenda.Single": {
    "Title.Left": { x: LEFT, y: 0.9, w: 3.5 },
    "MeetingInfo.Left": { x: LEFT, w: 3.4 },
    "AgendaItems.Right": { x: 5.2, y: 0.95, w: 7.1, h: 5.6, fontSize: 17 },
  },
  "Content.1Body.Single": { "Body.Center": { ...FULL, ...BODY } },
  "Content.1Body.Single+1Kicker": { "Body.Center": { ...FULL, ...BODY } },
  "Content.1Body.Single+1Source": { "Body.Center": { ...FULL, y: TOP, h: 4.85 }, "Source.Bottom": { ...FULL, y: 6.5, h: 0.4, fontSize: 11 } },
  "Content.1Body.Single+1Notes": MAIN_SUB_BODY("Body.Left", "Notes.Right"),
  "Content.1Body.Single+1Callout": {
    "Callout.Top": { ...FULL, y: TOP, h: 1.0, fontSize: 16, bold: true, spacing: TIGHT, anchor: "ctr" },
    "Body.Center": { ...FULL, y: 2.85, h: BOTTOM - 2.85 },
  },
  "Column.2Body.Equal": { "Body1.Left": { ...HALF[0], ...BODY }, "Body2.Right": { ...HALF[1], ...BODY } },
  "Column.2Body.MainSub": MAIN_SUB_BODY("Body1.Left", "Body2.Right"),
  "Summary.2Block.Equal": MAIN_SUB_BODY("Body1.Left", "Body2.Right"),
  "Column.3Body.Equal": { "Body1.Left": { ...THIRD[0], ...BODY }, "Body2.Center": { ...THIRD[1], ...BODY }, "Body3.Right": { ...THIRD[2], ...BODY } },
  "KPI.1Value.Single": { // 全幅にすると「列をまたぐ帯」と判定されて数値の枠でなくなる（group-layout の 0.8 規則）ので、少し狭くする
    "Value.Center": { ...HERO, y: 1.7, h: 2.2, fontSize: 96, align: "l", anchor: "b" },
    "ValueLabel.Center": { ...HERO, y: 4.0, h: 0.6, fontSize: 20, align: "l" },
    "ValueDesc.Center": { ...HERO, y: 4.65, h: 1.4, fontSize: 14, align: "l" },
  },
  "KPI.2Value.Equal": { ...kpi(HALF[0], "Value1.Left", "ValueLabel1.Left", TOP, 1.5, BOTTOM - TOP - 1.5, 66), ...kpi(HALF[1], "Value2.Right", "ValueLabel2.Right", TOP, 1.5, BOTTOM - TOP - 1.5, 66) },
  "KPI.3Value.Equal": {
    ...kpi(FIGURES[0], "Value1", "Label1", TOP, 1.35, BOTTOM - TOP - 1.35, 54), ...kpi(FIGURES[1], "Value2", "Label2", TOP, 1.35, BOTTOM - TOP - 1.35, 54), ...kpi(FIGURES[2], "Value3", "Label3", TOP, 1.35, BOTTOM - TOP - 1.35, 54),
  },
  "KPI.4Value.Grid": {
    ...kpi(HALF[0], "Value1.TL", "Label1.TL", 1.6, 1.05, 1.2, 44), ...kpi(HALF[1], "Value2.TR", "Label2.TR", 1.6, 1.05, 1.2, 44),
    ...kpi(HALF[0], "Value3.BL", "Label3.BL", 4.3, 1.05, 1.2, 44), ...kpi(HALF[1], "Value4.BR", "Label4.BR", 4.3, 1.05, 1.2, 44),
  },
  "Chart.1Chart.Single": { "Body.Center": { ...FULL, ...BODY, ...READING } },
  "Chart.1Chart.Single+1Analysis": MAIN_SUB_BODY("Body.Left", "Analysis.Right", READING),
  "Chart.2Chart.Equal": { "Body1.Left": { ...HALF[0], ...BODY, ...READING }, "Body2.Right": { ...HALF[1], ...BODY, ...READING } },
  "Table.1Table.Single+1Source": { "Body.Center": { ...FULL, y: TOP, h: 4.85 }, "Source.Bottom": { ...FULL, y: 6.5, h: 0.4, fontSize: 11 } },
  "Table.1Table.Single+1Notes": MAIN_SUB_BODY("Body.Left", "Notes.Right"),
  "Compare.2Option.Versus": {
    "OptionLabel1.Left": { ...VERSUS[0], y: TOP, h: 0.5, fontSize: 18, spacing: TIGHT },
    "OptionContent1.Left": { ...VERSUS[0], y: 2.6, h: BOTTOM - 2.6 },
    "OptionLabel2.Right": { ...VERSUS[1], y: TOP, h: 0.5, fontSize: 18, spacing: TIGHT },
    "OptionContent2.Right": { ...VERSUS[1], y: 2.6, h: BOTTOM - 2.6 },
  },
  "Summary.3Block.Equal": {
    ...Object.fromEntries(CARDS.flatMap((c, i): Array<[string, Patch]> => [
      [`CardHeading${i + 1}`, { ...c, y: TOP, h: 0.6, fontSize: 16 }],
      [`CardBody${i + 1}`, { ...c, y: 2.2, h: 3.6 }],
    ])),
    "Callout.Bottom": { ...FULL, y: 6.0, h: 0.85, fontSize: 16, bold: true, spacing: TIGHT, anchor: "ctr" },
  },
  "Quote.1Message.Single+1Attribution": {
    "Quote.Center": { x: 1.25, y: 1.6, w: 11.0, h: 3.2, fontSize: 30, anchor: "b" },
    "Attribution.Bottom": { x: 1.25, y: 5.0, w: 11.0, h: 0.6, align: "l" },
  },
  "Media.1Body+1Image": { "Body.Left": { ...TEXT_IMAGE[0], ...BODY }, "Image.Right": { ...TEXT_IMAGE[1], y: TOP, h: 4.3 } }, // 横長の写真が大きく入り、上端が文とそろう
};

/** 手順の組を、ほかのページの本文と同じ高さから始め、本文域の下端まで使えるようにする。手順名と本文の間は、比較の見出しと本文の間にそろえる。 */
const STEP_LIFT = 1.9 - TOP;
const STEP_NAME_H = 0.6;
const STEP_BODY_LIFT = STEP_LIFT + 0.14;
function liftSteps(def: LayoutDef): LayoutDef {
  if (!def.name.startsWith("Process.")) return def;
  return { ...def, placeholders: def.placeholders.map((p) => {
    if (/^Step\d/.test(p.name)) return { ...p, y: p.y - STEP_BODY_LIFT, h: BOTTOM - (p.y - STEP_BODY_LIFT) };
    if (!p.name.startsWith("Step")) return p;
    return { ...p, y: p.y - STEP_LIFT, ...(p.name.startsWith("StepName") ? { h: STEP_NAME_H } : {}) };
  }) };
}

/** 題名の下の副題。題名の半分より小さいと、注記に見える（本文の倍率が掛かる前の大きさ）。 */
const SUBTITLE_PT = 14;
const withSubtitle = (def: LayoutDef): LayoutDef => ({ ...def, placeholders: def.placeholders.map((p) => (p.name === "SlideSubtitle.Header" ? { ...p, fontSize: SUBTITLE_PT } : p)) });

/** 名前で引いた座標・大きさに置き換える。表に無いレイアウトはそのまま。未知の枠名は throw（書き間違いを通さない）。 */
export function refineGeometry(def: LayoutDef): LayoutDef {
  const patches = GEOMETRY[def.name];
  if (!patches) return withSubtitle(liftSteps(def));
  for (const n of Object.keys(patches)) if (!def.placeholders.some((p) => p.name === n)) throw new Error(`finish: "${def.name}" has no placeholder "${n}"`);
  return withSubtitle({ ...def, placeholders: def.placeholders.map((p) => ({ ...p, ...patches[p.name] })) });
}

interface Box { x: number; y: number; w: number; h: number }
export function boundsOf(ps: readonly Box[]): Box {
  const x = Math.min(...ps.map((p) => p.x));
  const y = Math.min(...ps.map((p) => p.y));
  return { x, y, w: Math.max(...ps.map((p) => p.x + p.w)) - x, h: Math.max(...ps.map((p) => p.y + p.h)) - y };
}

export const PANEL_PAD_X = 0.2;
export const PANEL_PAD_Y = 0.14;

/** 面に載る枠を、面の内側へ寄せる。上下に並ぶ枠は並びのまま下げ、面の下端に届く枠だけ縮める。特大の数字（40pt 超）は、
 *  狭くなった分だけ縮めて 1 行に保つ（下限 40pt は template-chrome の mapContent と同じ）。比較の見出しは、面の上端との間に
 *  「Before / After」の札（before-after が枠のすぐ上に描く）が入る分も下げる。 */
export function insetInto(panel: Box, p: LayoutPhDef, padX = PANEL_PAD_X): LayoutPhDef {
  const reachesBottom = p.y + p.h > panel.y + panel.h - PANEL_PAD_Y - 0.01;
  return { ...p, x: p.x + padX, w: p.w - 2 * padX, y: p.y + PANEL_PAD_Y + (p.name.startsWith("OptionLabel") ? LABEL_ROOM : 0), h: reachesBottom ? p.h - 2 * PANEL_PAD_Y : p.h,
    ...(p.fontSize > 40 ? { fontSize: Math.max(40, Math.round((p.fontSize * (p.w - 2 * padX)) / p.w)) } : {}) };
}

/** 1 枚の面に載せる枠の組。 */
const PANELS: Readonly<Record<string, ReadonlyArray<{ names: readonly string[]; color: LayoutDecoDef["color"]; edge?: "top" | "left" }>>> = {
  "Compare.2Option.Versus": [
    { names: ["OptionLabel1.Left", "OptionContent1.Left"], color: "accent", edge: "top" },
    { names: ["OptionLabel2.Right", "OptionContent2.Right"], color: "accent2", edge: "top" },
  ],
  "Summary.3Block.Equal": [1, 2, 3].map((i) => ({ names: [`CardHeading${i}`, `CardBody${i}`], color: "accent" as const, edge: "top" as const })),
  "Content.1Body.Single+1Callout": [{ names: ["Callout.Top"], color: "accent", edge: "left" }],
  "KPI.2Value.Equal": [["Value1.Left", "ValueLabel1.Left"], ["Value2.Right", "ValueLabel2.Right"]].map((names) => ({ names, color: "accent" as const, edge: "top" as const })),
  "KPI.3Value.Equal": [1, 2, 3].map((i) => ({ names: [`Value${i}`, `Label${i}`], color: "accent" as const, edge: "top" as const })),
  ...Object.fromEntries([3, 4].map((n) => [`Process.${n}Step.Sequential`, Array.from({ length: n }, (_, i) => ({ names: [`StepNumber${i + 1}`, `StepName${i + 1}`, `Step${i + 1}`], color: "accent" as const }))])),
};
const PANEL_TINT = 0.06;

/** 手順と数値 3 つの列は、面に載せた分だけ文字の幅が減るので、列のあきと内側の余白を詰めて取り戻す。 */
const TIGHT_PANELS = /^(Process\.|KPI\.3)/;
const TIGHT_GAP = 0.18;
const TIGHT_PAD_X = 0.15;
/** 面の中の文字の幅がこれより狭くなる列（左に帯のある型の 4 段）は、面を敷かない。手順名「4 週目：切替」が 1 行に入らなくなる。 */
const MIN_PANEL_TEXT_W = 2;
function tightColumns(def: LayoutDef): LayoutDef | undefined {
  if (!TIGHT_PANELS.test(def.name)) return def;
  const cells = def.placeholders.filter((p) => /^(Step|Value|Label)/.test(p.name));
  const xs = [...new Set(cells.map((p) => p.x))].sort((a, b) => a - b);
  const w = (Math.max(...cells.map((p) => p.x + p.w)) - xs[0] - TIGHT_GAP * (xs.length - 1)) / xs.length;
  if (w - 2 * TIGHT_PAD_X < MIN_PANEL_TEXT_W) return undefined;
  return { ...def, placeholders: def.placeholders.map((p) => (cells.includes(p) ? { ...p, x: xs[0] + xs.indexOf(p.x) * (w + TIGHT_GAP), w } : p)) };
}
const TEXT_CONTRAST = 4.5; // 面の上の文字の下限（WCAG AA）。届かない配色では本文の色で書き、色は面の辺と番号の矢印に残す
export const EDGE = 0.06;

/** 面と、数値の上の線を足す（デザインの型 card は本文をカードに載せるので対象外）。 */
export function withPanels(raw: LayoutDef, palette: Readonly<Record<PaletteKey, string>>): LayoutDef {
  if (raw.family !== "light") return raw;
  const def = tightColumns(raw);
  if (!def) return raw;
  const byName = new Map(def.placeholders.map((p) => [p.name, p] as const));
  const decos: LayoutDecoDef[] = [];
  const moved = new Map<string, LayoutPhDef>();
  for (const { names, color, edge } of PANELS[def.name] ?? []) {
    const phs = names.map((n) => byName.get(n)!);
    const b = boundsOf(phs);
    decos.push({ ...b, color, tint: PANEL_TINT });
    if (edge === "top") decos.push({ ...b, h: EDGE, color });
    if (edge === "left") decos.push({ ...b, w: EDGE, color });
    const fill = mix(palette.canvas, palette[color], PANEL_TINT);
    for (const p of phs) moved.set(p.name, { ...insetInto(b, p, TIGHT_PANELS.test(def.name) ? TIGHT_PAD_X : PANEL_PAD_X), ...(contrastRatio(palette[p.color], fill) < TEXT_CONTRAST ? { color: "bodyText" as const } : {}) });
  }
  if (/^KPI\.4/.test(def.name)) {
    for (const p of def.placeholders) if (/^Value\d/.test(p.name)) decos.push({ x: p.x, y: p.y - 0.12, w: p.w, h: 0.03, color: "accent" });
  }
  return decos.length ? { ...def, placeholders: def.placeholders.map((p) => moved.get(p.name) ?? p), decos: [...(def.decos ?? []), ...decos] } : def;
}

/** 箱の見出しを、ページの題名より大きくしない（題名が小さい左の帯の型では、段階の倍率だけだと追い越す）。`scale`: 書き出すときに本文の帯の文字へ掛かる倍率（題名には掛からない）。 */
export function headsUnderTitle(def: LayoutDef, scale: number): LayoutDef {
  const title = def.placeholders.find((p) => p.name === "SlideTitle.Header")?.fontSize;
  if (!title) return def;
  const max = Math.floor((title / scale) * 2) / 2;
  return { ...def, placeholders: def.placeholders.map((p) => (/^(OptionLabel|StepName|CardHeading)/.test(p.name) && p.fontSize > max ? { ...p, fontSize: max } : p)) };
}

/** 数値の枠を文字の高さに合わせ、ラベルをすぐ下へ寄せる（型を掛けると数値が縮み、枠の中に余りが出るため）。 */
export function snugValues(def: LayoutDef): LayoutDef {
  if (!/^KPI\.[234]/.test(def.name)) return def;
  const slack = new Map<string, number>(); // 値の枠の下端 → 詰める量
  const placeholders = def.placeholders.map((p) => {
    if (!/^Value\d/.test(p.name)) return p;
    const h = (p.fontSize * 1.3) / 72 + 0.1;
    slack.set(p.name.replace(/^Value(\d).*/, "$1"), p.h - h);
    return { ...p, h };
  });
  return { ...def, placeholders: placeholders.map((p) => {
    const n = /^(?:Value)?Label(\d)/.exec(p.name)?.[1];
    const d = n ? slack.get(n) ?? 0 : 0;
    return d ? { ...p, y: p.y - d, h: p.h + d } : p;
  }) };
}

/** 面の高さ（本文域の 8 割ほど。これより低いと、ページの下が空いて見える）。もっと多いスライドでは panel-fit が伸ばす。
 *  画像の横のカードは縮めず、文の無いスライドで 1 枚につなぐための印だけ付ける（solo-image）。 */
const PANEL_H: ReadonlyArray<[RegExp, number]> = [[/^Compare\.2Option/, 4.2], [/^Summary\.3Block/, 3.9], [/^KPI\.[23]/, 4.2], [/^Process\./, 4.2], [/^Column\.3Body/, 4.2], [/^Media\./, Infinity]];

/** 比較・カード・数値・手順の面を PANEL_H まで縮め、伸ばせる印を付ける。文字の枠は縮めない（多い文も同じ枠に入る）。 */
const panelHeight = (name: string) => PANEL_H.find(([re]) => re.test(name))?.[1];
/** 高さを PANEL_H で決めた面のあるレイアウトか（少ない内容を面の中で配る・panel-fit）。 */
export const hasShortPanels = (name: string): boolean => Number.isFinite(panelHeight(name));
export function shortPanels(def: LayoutDef): LayoutDef {
  const h = panelHeight(def.name);
  if (!h || !def.decos) return def;
  const isPanel = (d: LayoutDecoDef) => d.tint !== undefined || d.kind === "card";
  return { ...def, decos: def.decos.map((d) => (isPanel(d) ? { ...d, h: Math.min(d.h, h), fit: true } : d)) };
}

/** 左右の内側の余白を 0 にする（写真の上のキャプションは、帯の中で文字が端に付かないよう既定のまま）。 */
export function flushText(def: LayoutDef): LayoutDef {
  if (def.name.startsWith("Image.")) return def;
  return { ...def, placeholders: def.placeholders.map((p) => (p.type === "pic" || p.badge ? p : { ...p, flush: true })) };
}
