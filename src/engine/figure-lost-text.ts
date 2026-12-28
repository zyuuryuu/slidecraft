/**
 * figure-lost-text.ts — #1118 never-silent: text written in a figure that its type does not draw (a `sublabel` on a
 * timeline, `groups` on a pie …). What a type draws is not listed anywhere: whatever was written and is not among the
 * texts the painter draws (figure-drawn-text) is reported, so an engine that starts to draw a field needs no change
 * here (R8). Pure logic (R2).
 */
import type { DiagramSpec } from "./schema";
import type { SlideIR } from "./slide-schema";
import { barStyle } from "./xychart-data";
import { drawnTexts } from "./figure-drawn-text";
import { parseDiagramYaml } from "./diagram-node-shrink";
import { figureHeadings, figureSpec } from "./figure-title";
import { slideFigures } from "./slide-figures";
import { slideBlockDiagrams } from "./slide-diagrams";

interface Written { field: string; text: string }

const squeeze = (s: string) => s.replace(/\s+/g, "");
const SEPARATORS = /[\s()（）[\]:：«»/]+/;

/** Every text of `spec` meant to be read. Left out on purpose: names that the type never shows as such — the label of a
 *  start / end dot, the name of an only series (it has no legend) — and a pie's `center` (chart-setting reports it). */
function writtenTexts(spec: DiagramSpec): Written[] {
  const out: Written[] = [];
  const add = (field: string, ...texts: (string | undefined)[]) => {
    for (const text of texts) if (text?.trim()) out.push({ field, text });
  };
  const seriesNames = (s: readonly { name: string }[]) => (s.length > 1 ? s.map((x) => x.name) : []);
  add("title", spec.title);
  for (const n of spec.nodes) {
    if (n.shape !== "start" && n.shape !== "end") add("nodes の label", n.label);
    add("nodes の sublabel", n.sublabel);
    add("nodes の attributes", ...(n.attributes ?? []));
    add("nodes の methods", ...(n.methods ?? []));
  }
  add("edges の label", ...spec.edges.map((e) => e.label));
  add("groups の label", ...spec.groups.map((g) => g.label));
  add("lanes の label", ...spec.lanes.map((l) => l.label));
  add("fragments の label", ...spec.fragments.flatMap((f) => [f.label, ...f.dividers.map((d) => d.label)]));
  add("notes の text", ...spec.notes.map((n) => n.text));
  const { quadrant: q, gantt, xychart: x, scatter: s, radar, kpi } = spec;
  if (q) add("quadrant の文字", q.xLow, q.xHigh, q.yLow, q.yHigh, q.q1, q.q2, q.q3, q.q4, q.sizeLabel, ...q.points.map((p) => p.label));
  if (gantt) add("gantt の文字", ...gantt.tasks.flatMap((t) => [t.name, t.section]), ...(gantt.phases ?? []).flatMap((p) => [p.name, p.note]));
  if (x) add("xychart の文字", x.xlabel, x.ylabel, ...x.categories, ...(x.table ?? []).flatMap((t) => [t.name, ...t.values]), ...(x.groups ?? []).map((g) => g.label), ...seriesNames(barStyle(x) === "range" ? x.series.filter((o) => o.kind !== "bar") : x.series)); // a range has no legend: its bars say both values
  if (s) add("scatter の文字", s.xlabel, s.ylabel, s.sizeLabel, ...seriesNames(s.series), ...s.series.flatMap((r) => r.points.map((p) => p.label)));
  if (radar) add("radar の文字", ...radar.axes, ...seriesNames(radar.series));
  if (kpi) add("kpi の文字", ...kpi.cards.flatMap((c) => [c.value, c.label, c.delta]));
  return out;
}

/** What `spec` says and the drawing does not show. A text shorter than three characters has to stand on its own in the
 *  drawing ("A" is not shown by "DATA"). */
export function lostTexts(spec: DiagramSpec): Written[] {
  const drawn = drawnTexts(spec);
  const whole = new Set(drawn.flatMap((t) => [squeeze(t), ...t.split("\n").map(squeeze), ...t.split(SEPARATORS)]));
  const all = squeeze(drawn.join(""));
  return writtenTexts(spec).filter(({ text }) => {
    const t = squeeze(text);
    return !whole.has(t) && !(t.length > 2 && all.includes(t));
  });
}

const SHOWN = 3;
const shorten = (s: string) => { const t = s.replace(/\s+/g, " ").trim(); return [...t].length > 20 ? `${[...t].slice(0, 20).join("")}…` : t; };

function message(spec: DiagramSpec, lost: readonly Written[]): string {
  const byField = new Map<string, string[]>();
  for (const { field, text } of lost) byField.set(field, [...(byField.get(field) ?? []), text]);
  const named = [...byField].map(([field, texts]) =>
    `${field}${texts.slice(0, SHOWN).map((t) => `「${shorten(t)}」`).join("")}${texts.length > SHOWN ? ` ほか ${texts.length - SHOWN} 件` : ""}`);
  const title = byField.has("title") ? "図の title は、図を 2 つ以上並べたときと、円グラフのときに見出しになります。ほかの図が 1 つのときはスライドの題名か本文に書いてください" : "";
  const rest = byField.size > (title ? 1 : 0) ? "この種類の図で描く項目に移すか、本文に書いてください" : "";
  return `図（type: ${spec.type}）に書いた文字のうち、描かれないものがあります: ${named.join(" / ")}。${[title, rest].filter(Boolean).join("。")}`;
}

/** Per figure of the slide (in a ```layout block too): one message naming the texts that are not drawn. */
export function lostTextMessages(slide: SlideIR): string[] {
  const headings = figureHeadings(slide);
  const blocks = slideBlockDiagrams(slide);
  // What the slide says outside its figures: a title repeated there is not lost.
  const said = squeeze([
    ...slide.placeholders.flatMap((p) => p.paragraphs.map((q) => q.segments.map((s) => s.text).join(""))),
    ...slideFigures(slide).flatMap((f) => (f.kind === "code" ? [blocks.reduce((t, yaml) => t.replace(yaml, ""), f.content)] : [])),
  ].join("\n"));
  const check = (spec: DiagramSpec | undefined, hasHeading: boolean): string[] => {
    const lost = spec ? lostTexts(spec).filter(({ field, text }) => field !== "title" || (!hasHeading && !said.includes(squeeze(text)))) : [];
    return lost.length ? [message(spec!, lost)] : [];
  };
  return [...slideFigures(slide).flatMap((f, i) => check(figureSpec(f), !!headings[i])), ...blocks.flatMap((yaml) => check(parseDiagramYaml(yaml), false))];
}
