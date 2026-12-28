/**
 * figure-alt.ts — #1120: the alternative text (`descr`) and the readable name of a figure, chart or table in the
 * exported PPTX, made from its own source. What a screen reader says instead of drawing the figure: what kind it is,
 * then its labels and numbers. The words are Japanese, as the app's own; the manuscript has no notation for them.
 *
 * Only the outermost shape carries it: the small shapes inside a figure stay unnamed parts of one object.
 * Pure logic (R2).
 */
import { parseInline } from "./md-inline";
import { escXml } from "./md-to-ooxml";
import type { DiagramSpec, DiagramType, XyChart } from "./schema";
import { areaName } from "./quadrant-data";
import { tableGrid, isAnchor } from "./table-merge";
import { cellShares } from "./table-values";
import { barStyle, drawnSeries, isHorizontal } from "./xychart-data";

/** Longest alternative text (characters): a listener has to sit through all of it. */
export const ALT_MAX = 250;
const ITEM_MAX = 40;
/** A card has whole sentences, not names. */
const CARD_ITEM_MAX = 120;
/** Room for "、ほか 99 件" at the end of a cut list. */
const REST = 9;

export interface FigureAlt { kind: string; descr: string }
/** One sentence: "head: a、b、c". */
interface Part { head?: string; items: string[] }

const TYPE_KIND: Record<DiagramType, string> = {
  flowchart: "流れ図", network: "ネットワーク図", orgchart: "組織図", sequence: "シーケンス図", timeline: "タイムライン",
  quadrant: "四象限の図", pie: "円グラフ", gantt: "ガントチャート", journey: "カスタマージャーニー", xychart: "グラフ",
  scatter: "散布図", radar: "レーダーチャート", kpi: "数字カード",
};

/** Mermaid diagrams whose kind the DiagramSpec does not tell (drawn as a flowchart), or that have none (a picture). */
const MERMAID_KIND: [RegExp, string][] = [
  [/^classDiagram/i, "クラス図"], [/^stateDiagram/i, "状態図"], [/^erDiagram/i, "ER 図"], [/^mindmap/i, "マインドマップ"],
  [/^(?:graph|flowchart)/i, "流れ図"], [/^gitGraph/i, "Git の履歴図"], [/^C4/i, "C4 図"], [/^requirement/i, "要求図"],
  [/^sankey/i, "サンキー図"], [/^block/i, "ブロック図"], [/^architecture/i, "構成図"], [/^packet/i, "パケット図"],
  [/^kanban/i, "カンバン"], [/^treemap/i, "ツリーマップ"], [/^radar/i, "レーダーチャート"],
];

const clean = (s: string) => s.replace(/<br\s*\/?>/gi, " ").replace(/\s+/g, " ").trim();
const clip = (s: string, max = ITEM_MAX) => ([...s].length > max ? `${[...s].slice(0, max - 1).join("")}…` : s);

/** The sentences after the kind, each given its share of what is left, so a long first one does not silence the others. */
function compose(kind: string, parts: Part[], itemMax = ITEM_MAX): FigureAlt {
  const said = parts.map((p) => ({ head: p.head, items: p.items.map((i) => clip(clean(i), itemMax).replace(/。$/, "")).filter(Boolean) })).filter((p) => p.items.length > 0);
  let descr = kind;
  said.forEach(({ head, items }, k) => {
    const room = Math.floor((ALT_MAX - descr.length) / (said.length - k));
    let text = `。${head ? `${clip(clean(head))}: ` : ""}`;
    let n = 0;
    for (; n < items.length; n++) {
      const next = `${n ? "、" : ""}${items[n]}`;
      if (text.length + next.length + (n < items.length - 1 ? REST : 0) > room) break;
      text += next;
    }
    if (n === 0) return; // not even one fits: leave the sentence out
    descr += n < items.length ? `${text}、ほか ${items.length - n} 件` : text;
  });
  return { kind, descr };
}

const axes = (x: string, y: string): Part => ({ items: [...(clean(x) ? [`横軸は${clean(x)}`] : []), ...(clean(y) ? [`縦軸は${clean(y)}`] : [])] });
const valued = (names: readonly string[], values: readonly number[]) => values.map((v, i) => `${names[i] ?? ""} ${v}`);

const SERIES_KIND = { bar: "棒", line: "折れ線", area: "面", target: "目標" };
function xychartKind(x: XyChart): string {
  const style = barStyle(x);
  if (style === "waterfall") return "増減要因のグラフ";
  const kinds = new Set(x.series.map((s) => s.kind).filter((k) => k !== "target")); // a target is a mark on the bars
  if (kinds.size > 1) return "複合グラフ";
  if (kinds.has("line")) return "折れ線グラフ";
  const pile = style === "stacked" ? "積み上げ" : style === "percent" ? "100% 積み上げ" : "";
  return pile + (kinds.has("area") ? "面グラフ" : isHorizontal(x) ? "横棒グラフ" : "棒グラフ");
}

const range = (low: string, high: string) => [low, high].map(clean).filter(Boolean).join("から") + (clean(low) && clean(high) ? "まで" : "");

function kindOf(spec: DiagramSpec): string {
  const all = (shape: string) => spec.nodes.length > 0 && spec.nodes.every((n) => n.shape === shape);
  // A state diagram is a flowchart by now; only its start / end marks tell (Mermaid's are the one source of them).
  if (spec.type === "flowchart" && spec.nodes.some((n) => n.shape === "start" || n.shape === "end")) return "状態図";
  if (spec.type === "flowchart") return all("class") ? "クラス図" : all("entity") ? "ER 図" : TYPE_KIND.flowchart;
  if (spec.type === "pie" && spec.pie?.style === "doughnut") return "ドーナツグラフ";
  if (spec.type === "xychart" && spec.xychart) return xychartKind(spec.xychart);
  if (spec.type === "scatter" && spec.scatter?.series.some((s) => s.points.some((p) => p.size !== undefined))) return "バブルチャート";
  return TYPE_KIND[spec.type];
}

function partsOf(spec: DiagramSpec): Part[] {
  const labels = spec.nodes.map((n) => n.label);
  switch (spec.type) {
    case "sequence": return [{ items: labels }, { head: "やりとり", items: spec.edges.map((e) => e.label ?? "") }];
    case "timeline": return [{ items: spec.nodes.map((n) => [n.label, (n.attributes ?? []).join("・")].join(" ")) }];
    case "journey": return [{ items: spec.nodes.map((n) => `${n.label}（満足度 ${n.value ?? 0}）`) }];
    case "pie": return [{ items: spec.nodes.map((n) => `${n.label} ${n.value ?? 0}`) }, { head: "中央", items: [spec.pie?.style === "doughnut" ? spec.pie.center ?? "" : ""] }];
    case "gantt": return [{ head: "段階", items: (spec.gantt?.phases ?? []).map((p) => [p.name, p.note].filter(Boolean).join(" ")) }, { items: (spec.gantt?.tasks ?? []).map((t) => t.name) }];
    case "kpi": return [{ items: (spec.kpi?.cards ?? []).map((c) => `${c.label} ${c.value}${c.delta ? `（${c.delta}）` : ""}`) }];
    case "quadrant": {
      const q = spec.quadrant;
      return q ? [axes(range(q.xLow, q.xHigh), range(q.yLow, q.yHigh)), { items: q.points.map((p) => `${p.label}（${areaName(q, p.x, p.y)}${p.size === undefined ? "" : `、${q.sizeLabel || "大きさ"} ${p.size}`}）`) }] : [];
    }
    case "xychart": {
      const x = spec.xychart;
      if (!x) return [];
      return [isHorizontal(x) ? axes(x.ylabel, x.xlabel) : axes(x.xlabel, x.ylabel), ...drawnSeries(x).map((s, _, all) => ({ head: s.name || (all.length > 1 ? SERIES_KIND[s.kind] : undefined), items: valued(x.categories, s.values) }))];
    }
    case "scatter": {
      const s = spec.scatter;
      if (!s) return [];
      return [axes(s.xlabel, s.ylabel), ...s.series.map((r) => ({ head: r.name, items: r.points.map((p) => `${p.label}（${[p.x, p.y, ...(p.size !== undefined ? [p.size] : [])].join(", ")}）`) }))];
    }
    case "radar": return (spec.radar?.series ?? []).map((s) => ({ head: s.name, items: valued(spec.radar!.axes, s.values) }));
    default: return [{ items: labels }];
  }
}

/** A diagram or chart. `kind` = what its Mermaid source calls it (mermaidKind), when that says more than the spec. */
export function diagramAlt(spec: DiagramSpec, kind = kindOf(spec)): FigureAlt {
  return compose(kind, partsOf(spec));
}

/** The kind a ```mermaid source names, for those the DiagramSpec cannot tell. */
export function mermaidKind(source: string): string | undefined {
  const body = source.trim().replace(/^---\s*\n[\s\S]*?\n---\s*\n?/, "");
  const head = body.split("\n").map((l) => l.trim()).find((l) => l && !l.startsWith("%%")) ?? "";
  return MERMAID_KIND.find(([re]) => re.test(head))?.[1];
}

const unescape = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&");

/** A Mermaid figure exported as a picture: the texts drawn in its SVG. */
export function mermaidPictureAlt(source: string, svg: string): FigureAlt {
  const texts = [...svg.matchAll(/<(text|foreignObject)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => clean(unescape(m[2].replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, ""))));
  return compose(mermaidKind(source) ?? "図", [{ items: [...new Set(texts)] }]);
}

/** A table: its size, the column headings, and what each row is about. */
export function tableAlt(rows: readonly string[][], header: boolean): FigureAlt {
  const grid = tableGrid(rows, header);
  const plain = (s: string) => parseInline(s).map((seg) => seg.text).join("");
  const cells = grid.at.flatMap((row, r) => row.filter((cell, c) => isAnchor(cell, r, c)));
  const body = grid.at.length - grid.headerRows;
  return compose("表", [
    { items: [`${body} 行 ${grid.at[0]?.length ?? 0} 列`] },
    { head: "見出し", items: cells.filter((c) => c.r < grid.headerRows).map((c) => plain(c.text)) },
    { head: "1 列目", items: cells.filter((c) => c.r >= grid.headerRows && c.c === 0).map((c) => plain(c.text)) },
  ]);
}

/** The shapes over a table (ADR-0052): the ratings and the split bars, which its cells no longer say. Bars repeat the numbers beside them. */
export function tableVisualsAlt(rows: readonly string[][], header: boolean, shapes: readonly { kind: string; r: number; c: number; quarters?: number }[]): FigureAlt {
  const { at } = tableGrid(rows, header);
  const said = (r: number, c: number) => parseInline(at[r][c].text).map((seg) => seg.text).join("");
  const place = (r: number, c: number) => [c > 0 ? said(r, 0) : "", header ? said(0, c) : ""].filter(Boolean).join(" ");
  const shares = new Map(shapes.filter((s) => s.kind === "bar" && cellShares(at[s.r][s.c].text)).map((s) => [`${s.r},${s.c}`, `${place(s.r, s.c)} ${said(s.r, s.c)}`]));
  const items = [...shares.values(), ...shapes.filter((s) => s.kind === "circle").map((s) => `${place(s.r, s.c)} ${s.quarters! * 25}%`)];
  return items.length > 0 ? compose("表の評価", [{ items }]) : { kind: "表の棒", descr: "" };
}

/** A shape that says nothing by itself: PowerPoint's own mark for it, so that neither a screen reader nor the
 *  accessibility checker stops there. */
const DECORATIVE = `<a:extLst><a:ext uri="{C183D7F6-B498-43B3-948B-1728B52AA6E4}"><adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/></a:ext></a:extLst>`;

/** Rewrite the first `<p:cNvPr>` of `xml` (its outermost shape). */
function describe(xml: string, name: string, descr: string | undefined): string {
  return xml.replace(/<p:cNvPr\b[^>]*?\bid="(\d+)"[^>]*?(\/>|>)/, (_m, id: string, end: string) => {
    const open = `<p:cNvPr id="${id}" name="${escXml(name)}"`;
    if (descr !== undefined) return `${open} descr="${escXml(descr)}"${end}`;
    return end === "/>" ? `${open}>${DECORATIVE}</p:cNvPr>` : `${open}>${DECORATIVE}`;
  });
}

export type FigureNamer = (xml: string, alt: FigureAlt) => string;

/** Names the figures of one slide, "表 1", "表 2" …, and writes name and `descr` on a figure's outermost shape. A
 *  FigureAlt with an empty `descr` marks a decoration. */
export function figureNamer(): FigureNamer {
  const count = new Map<string, number>();
  return (xml, { kind, descr }) => {
    if (!/^\s*<p:(?:grpSp|graphicFrame|pic)>/.test(xml)) return xml; // loose shapes have no outermost one
    const n = (count.get(kind) ?? 0) + 1;
    count.set(kind, n);
    return describe(xml, `${kind} ${n}`, descr || undefined);
  };
}

/** #1144: name every outermost group of `xml`; the shapes between them, and those inside, stay as they are. */
export function nameGroups(xml: string, named: FigureNamer, about: (group: string) => FigureAlt): string {
  let out = "", depth = 0, from = 0;
  for (const m of xml.matchAll(/<(\/?)p:grpSp>/g)) {
    if (!m[1]) {
      if (depth++ === 0) { out += xml.slice(from, m.index); from = m.index; }
    } else if (--depth === 0) {
      const end = m.index + m[0].length;
      const group = xml.slice(from, end);
      out += named(group, about(group));
      from = end;
    }
  }
  return out + xml.slice(from);
}

/** The shapes outside every group that say nothing — a card's background, a rule, an arrow between two boxes — get the
 *  mark of a decoration, else PowerPoint's accessibility checker asks for a text on each. Shapes with a text and the
 *  template's placeholders need none; a picture without a text stays as it is, for its author to describe. */
export function markLooseShapes(xml: string): string {
  let depth = 0;
  return xml.replace(/<(\/?)p:grpSp>|<p:(sp|cxnSp)>[\s\S]*?<\/p:\2>/g, (shape: string, close: string | undefined, tag: string | undefined) => {
    if (!tag) { depth += close ? -1 : 1; return shape; }
    if (depth > 0 || /<a:t>\s*[^\s<]|<p:ph\b/.test(shape)) return shape;
    const about = shape.match(/<p:cNvPr\b[\s\S]*?<p:cNv(?:Sp|CxnSp)Pr\b/)?.[0] ?? "";
    if (/\bdescr="[^"]|<adec:decorative\b/.test(about)) return shape;
    return describe(shape, unescape(about.match(/\bname="([^"]*)"/)?.[1] ?? ""), undefined);
  });
}

/** What a group shows, in order: its paragraphs, and the descriptions of its pictures. */
function shownIn(group: string): string[] {
  return [...group.matchAll(/<a:p>[\s\S]*?<\/a:p>|<p:pic>[\s\S]*?<\/p:pic>/g)].map(([part]) =>
    clean(unescape(part.startsWith("<a:p>") ? [...part.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)].map((t) => t[1]).join("") : part.match(/\bdescr="([^"]*)"/)?.[1] ?? "")));
}

/** A card starts with its own background, which PptxGenJS names "Shape N"; a drawing (`<svg>`) starts with an outline. */
const isCard = (group: string) => /^<p:grpSp>[\s\S]*?<p:sp>\s*<p:nvSpPr>\s*<p:cNvPr\b[^>]*name="Shape \d+"(?:(?!<\/p:sp>|<a:custGeom>)[\s\S])*<\/p:sp>/.test(group);

/** A group of a ```layout block says its own texts; a drawing without a text only that it is there. */
export function cardAlt(group: string): FigureAlt {
  const items = shownIn(group).filter(Boolean);
  return compose(isCard(group) ? "カード" : "図形", [{ items }], CARD_ITEM_MAX);
}

/** A red circle or box over a figure, with what its label says. */
export function markAlt(group: string): FigureAlt {
  return compose(/<a:prstGeom prst="ellipse"/.test(group) ? "赤丸" : "赤枠", [{ items: shownIn(group) }]);
}

/** The icon beside a heading repeats what the heading says. */
export const ICON_ALT: FigureAlt = { kind: "アイコン", descr: "" };
