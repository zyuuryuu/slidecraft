/**
 * layout-block-parse.ts — #824 spike: the ```layout fence's source (a SAFE SUBSET of HTML/CSS) → a typed
 * node tree + issues. The vocabulary is what an LLM already writes well (div / flex / grid / h / p), but
 * every value is closed: colours are theme tokens only, font sizes are steps, lengths are px of the
 * 1280×720 slide. Anything outside the subset is REPORTED (never silently dropped, never passed through):
 * the tree keeps what it understood, the issues say what it ignored.
 *
 * No DOM, no regex-HTML-sanitizer: a tiny tokenizer that only knows the allowed tags. Pure logic (R2).
 */

import { parseColor, type ColorRef } from "./layout-block-color";
export { parseColor, type ColorRef };

export type FontStep = "small" | "medium" | "large" | "1.5em" | "x-large" | "xx-large" | "xxx-large" | "4em" | "5em" | "6em";
export type Align = "start" | "center" | "end" | "stretch";
export type Justify = "start" | "center" | "end" | "space-between";

export interface LStyle {
  display?: "flex" | "grid" | "block";
  dir?: "row" | "column";
  /** grid-template-columns as fr weights (`repeat(3, 1fr)` → [1,1,1]). */
  cols?: number[];
  /** The widths (inches) of the columns written in px (`170px 1fr` → [1.77, undefined]). */
  colIn?: Array<number | undefined>;
  gap?: number; // inches
  pad?: [number, number, number, number]; // inches, t r b l
  align?: Align;
  justify?: Justify;
  grow?: number;
  width?: number; // inches
  height?: number; // inches
  /** #1117: `width:100%` / `height:100%` — take all the room that is left on that axis. */
  full?: { width?: boolean; height?: boolean };
  bg?: ColorRef;
  border?: { pt: number; color: ColorRef };
  radius?: number; // inches
  color?: ColorRef;
  size?: FontStep;
  textAlign?: "left" | "center" | "right";
  bold?: boolean;
  /** #856: `<img>` object-fit; `border-radius: 50%` = circle crop. */
  fit?: "cover" | "contain";
  circle?: boolean;
}

export type LNode =
  | { t: "box"; style: LStyle; children: LNode[] }
  | { t: "text"; tag: "h1" | "h2" | "h3" | "p"; text: string; style: LStyle; runs?: TextPart[] }
  | { t: "icon"; name: string; style: LStyle }
  | { t: "diagram"; yaml: string; style: LStyle }
  | MediaNode;

/** #857: one styled stretch of a heading/paragraph (`<strong>` / `<em>` / `<span style>`); texts join to `text`. */
export interface TextPart { text: string; bold?: boolean; italic?: boolean; color?: ColorRef }

export interface LIssue { code: "parse" | "tag" | "attr" | "css" | "color" | "icon" | "overflow" | "min-font" | "contrast" | "word-break" | "overlap"; message: string;
  /** The text the message is about: the same fault on several texts is reported as one (layout-block-check). */
  at?: string;
  /** Readable as it is, only worth a look. */
  weak?: true;
  /** How far (inches) it runs over. */
  by?: number }

import { imgNode, svgNode, svgShape, SVG_SHAPE_TAGS, type MediaNode, type SvgItem } from "./layout-block-media";
import { addSvgText, closeSvgText, openSvgText, openTspan, type SvgInk, type SvgText } from "./layout-block-svg-text";

export const LAYOUT_LANG = "layout";
/** A code figure whose fence is ```layout is drawn as a layout block, not as monospace text (the spike's
 *  hook: the md parser already keeps any fenced block as a code figure, so no SlideIR change is needed). */
export const isLayoutBlock = (c: { lang?: string }): boolean => c.lang === LAYOUT_LANG;
const PX = 1 / 96; // px → inches (the slide is 1280×720 px)
const TEXT_TAGS = new Set(["h1", "h2", "h3", "p"]);
const STEPS: readonly FontStep[] = ["small", "medium", "large", "1.5em", "x-large", "xx-large", "xxx-large", "4em", "5em", "6em"];

/** #993: one stretch of characters inside a heading/paragraph, as offsets into the source. */
export interface TextSpot { start: number; end: number; style: Omit<TextPart, "text"> }
/** #993: where a text node's characters are in the source. `at` = just inside its tag (where text goes when it has none).
 *  `svg` = a drawing's `<text>`; its node is the drawing. */
export type TextSource = { at: number; spots: TextSpot[] } & ({ node: LNode & { t: "text" }; svg?: undefined } | { node: LNode & { t: "svg" }; svg: SvgText })
/** Where the opening tag of each element of a drawing is in the source, with its attributes (read by
 *  layout-block-svg-edit). A `<tspan>` has the item of the `<text>` it is in. */
export interface SvgSource { svg: LNode & { t: "svg" }; item: SvgItem; tag: string; attrs: Record<string, string>; start: number; end: number }
/** #1002: where a box's / an icon's opening tag is in the source, and where its whole element ends (read by
 *  layout-block-look and layout-block-cards). */
export interface TagSource { node: LNode & { t: "box" | "icon" }; start: number; end: number; outerEnd: number }

const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

function parseLength(v: string): number | undefined {
  const m = v.trim().match(/^(-?\d+(?:\.\d+)?)(px)?$/);
  return m ? Number(m[1]) * PX : undefined;
}

function parseBox4(v: string): [number, number, number, number] | undefined {
  const parts = v.trim().split(/\s+/).map(parseLength);
  if (parts.some((p) => p === undefined) || parts.length < 1 || parts.length > 4) return undefined;
  const [a, b = a, c = a, d = b] = parts as number[];
  return [a, b, c, d];
}

/** `repeat(3, 1fr)`, or a list of fr and px widths. */
function parseCols(v: string): Pick<LStyle, "cols" | "colIn"> | undefined {
  const rep = v.trim().match(/^repeat\(\s*(\d+)\s*,\s*(\d+(?:\.\d+)?)fr\s*\)$/);
  if (rep) return { cols: Array.from({ length: Math.min(12, Number(rep[1])) }, () => Number(rep[2])) };
  const list = v.trim().split(/\s+/).map((p) => p.match(/^(\d+(?:\.\d+)?)(fr|px)$/));
  if (!list.every((m) => m && Number(m[1]) > 0)) return undefined;
  const px = list.map((m) => (m![2] === "px" ? Number(m![1]) * PX : undefined));
  return { cols: list.map((m) => (m![2] === "fr" ? Number(m![1]) : 0)), ...(px.some((w) => w !== undefined) ? { colIn: px } : {}) };
}

const ALIGN: Record<string, Align> = { start: "start", "flex-start": "start", center: "center", end: "end", "flex-end": "end", stretch: "stretch" };
const JUSTIFY: Record<string, Justify> = { start: "start", "flex-start": "start", center: "center", end: "end", "flex-end": "end", "space-between": "space-between" };

/** One `style="…"` → LStyle. Each declaration outside the subset adds one issue. */
export function parseStyle(src: string, issues: LIssue[]): LStyle {
  const s: LStyle = {};
  for (const decl of src.split(";")) {
    const i = decl.indexOf(":");
    if (i < 0) { if (decl.trim()) issues.push({ code: "css", message: `CSS の書式が読めません: ${decl.trim()}` }); continue; }
    const prop = decl.slice(0, i).trim().toLowerCase();
    const val = decl.slice(i + 1).trim();
    const lower = val.toLowerCase();
    let ok: boolean;
    switch (prop) {
      case "display": ok = lower === "flex" || lower === "grid" || lower === "block"; if (ok) s.display = lower as LStyle["display"]; break;
      case "flex-direction": ok = lower === "row" || lower === "column"; if (ok) s.dir = lower as LStyle["dir"]; break;
      case "grid-template-columns": { const c = parseCols(lower); ok = !!c; if (c) { s.cols = c.cols; s.colIn = c.colIn; } break; }
      case "gap": { const g = parseLength(lower); ok = g !== undefined; if (ok) s.gap = g; break; }
      case "padding": { const p = parseBox4(lower); ok = !!p; if (p) s.pad = p; break; }
      case "align-items": ok = lower in ALIGN; if (ok) s.align = ALIGN[lower]; break;
      case "justify-content": ok = lower in JUSTIFY; if (ok) s.justify = JUSTIFY[lower]; break;
      case "flex": { const n = Number(lower.split(/\s+/)[0]); ok = Number.isFinite(n) && n >= 0; if (ok) s.grow = n; break; }
      case "width": case "height": { if (lower === "100%") { s.full = { ...s.full, [prop]: true }; ok = true; break; } const l = parseLength(lower); ok = l !== undefined; if (ok) s[prop] = l; break; }
      case "background": case "background-color": { const c = parseColor(val); ok = !!c; if (c) s.bg = c; break; }
      case "color": { const c = parseColor(val); ok = !!c; if (c) s.color = c; break; }
      case "border": {
        const m = val.match(/^(\d+(?:\.\d+)?)px\s+solid\s+(.+)$/i);
        const c = m && parseColor(m[2]);
        ok = !!c; if (m && c) s.border = { pt: Number(m[1]) * 0.75, color: c }; break;
      }
      case "border-radius": {
        if (lower === "50%") { s.circle = true; ok = true; break; }
        const r = parseLength(lower); ok = r !== undefined; if (ok) s.radius = r; break;
      }
      case "object-fit": ok = lower === "cover" || lower === "contain"; if (ok) s.fit = lower as LStyle["fit"]; break;
      case "font-size": ok = (STEPS as readonly string[]).includes(lower); if (ok) s.size = lower as FontStep; break;
      case "text-align": ok = lower === "left" || lower === "center" || lower === "right"; if (ok) s.textAlign = lower as LStyle["textAlign"]; break;
      case "font-weight": ok = lower === "bold" || lower === "normal" || lower === "700" || lower === "400"; if (ok) s.bold = lower === "bold" || lower === "700"; break;
      default: ok = false;
    }
    if (!ok) {
      const colorish = /color|background|border/.test(prop) && /#|rgb|hsl/.test(lower);
      issues.push(colorish
        ? { code: "color", message: `色はテーマの値（var(--accent1) など）と、それを white・black・var(--bg1) に寄せた color-mix だけ使えます: ${prop}: ${val}` }
        : { code: "css", message: `使えない CSS です（無視しました）: ${prop}: ${val}` });
    }
  }
  return s;
}

/** Whether the source can be edited in place in spite of `issues`: what is only not drawn (CSS, a colour, an icon, an
 *  attribute outside the subset) leaves every text and tag where it is; a tag that could not be read does not. */
export const isEditable = (issues: readonly LIssue[]): boolean => issues.every((i) => i.code !== "parse" && i.code !== "tag");

/** Source characters → the text they mean (white space collapses, as in HTML). encodeText is the inverse. */
export const decodeText = (raw: string): string => decode(raw.replace(/\s+/g, " "));
export const encodeText = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** #1069: the YAML of a `<diagram>` without the blank lines around it and the indent it stands in. */
function dedent(raw: string): string {
  const lines = raw.replace(/^[ \t]*\r?\n/, "").trimEnd().split(/\r?\n/);
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
  return lines.map((l) => l.slice(indent)).join("\n");
}
/** What a `<diagram>`'s style may say: its size. The figure's own look is in its YAML. */
const DIAGRAM_STYLE: ReadonlySet<string> = new Set(["width", "height", "full", "grow"]);

type Tok = { k: "open"; tag: string; attrs: Record<string, string>; self: boolean; start: number; end: number } | { k: "close"; tag: string; end: number } | { k: "text"; text: string; start: number; end: number } | { k: "diagram"; yaml: string; attrs: Record<string, string>; start: number; end: number };

function tokenize(src: string, issues: LIssue[]): Tok[] {
  const out: Tok[] = [];
  const re = /<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[a-zA-Z][a-zA-Z0-9-]*\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<!--[\s\S]*?-->|([^<]+)|(<)/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (m[4] !== undefined) { out.push({ k: "text", text: decodeText(m[4]), start: m.index, end: re.lastIndex }); continue; } // spaces kept: they matter between inline tags
    if (m[5] !== undefined) { issues.push({ code: "parse", message: "閉じていない < があります" }); continue; }
    if (!m[1]) continue; // comment
    const tag = m[1].toLowerCase();
    if (m[0].startsWith("</")) { out.push({ k: "close", tag, end: re.lastIndex }); continue; }
    const attrs: Record<string, string> = {};
    for (const a of (m[2] ?? "").matchAll(/([a-zA-Z][a-zA-Z0-9-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? "");
    if (tag === "diagram") { // #1069: its content is YAML, read as written (no tags, no entities)
      const close = src.indexOf("</diagram>", re.lastIndex);
      if (close < 0) issues.push({ code: "parse", message: "<diagram> が閉じていません（</diagram> が要ります）" });
      const end = close < 0 ? src.length : close;
      out.push({ k: "diagram", yaml: dedent(src.slice(re.lastIndex, end)), attrs, start: re.lastIndex, end });
      re.lastIndex = close < 0 ? src.length : close + "</diagram>".length;
      continue;
    }
    out.push({ k: "open", tag, attrs, self: m[3] === "/" || tag === "icon" || tag === "img", start: m.index, end: re.lastIndex });
  }
  return out;
}

const INLINE_TAGS = new Set(["strong", "b", "em", "i", "span"]);

/** Join each heading/paragraph's runs into `text` (trimmed, inner spaces kept); keep `runs` only when some
 *  stretch is styled, so a plain paragraph is exactly what it was before #857. */
function normalizeText(n: LNode): void {
  if (n.t === "box") { n.children.forEach(normalizeText); return; }
  if (n.t !== "text" || !n.runs) return;
  const runs = n.runs.map((r) => ({ ...r }));
  if (runs.length) { runs[0].text = runs[0].text.trimStart(); runs[runs.length - 1].text = runs[runs.length - 1].text.trimEnd(); }
  const kept = runs.filter((r) => r.text !== "");
  n.text = kept.map((r) => r.text).join("");
  if (kept.some((r) => r.bold !== undefined || r.italic || r.color)) n.runs = kept;
  else delete n.runs;
}

/** Parse a ```layout source. Root = an implicit column box holding the top-level elements. `texts` = where each
 *  heading/paragraph is written, in order (#993; read by layout-block-text); `tags` = where each box and icon is. */
export function parseLayoutBlock(src: string): { root: LNode & { t: "box" }; issues: LIssue[]; texts: TextSource[]; tags: TagSource[]; drawn: SvgSource[] } {
  const drawn: SvgSource[] = [];
  const texts: TextSource[] = [];
  const tags: TagSource[] = [];
  const issues: LIssue[] = [];
  const root: LNode & { t: "box" } = { t: "box", style: { display: "flex", dir: "column", align: "stretch" }, children: [] };
  type Inline = Omit<TextPart, "text">;
  const stack: Array<{ tag: string; node: (LNode & { t: "box" }) | (LNode & { t: "text" }) | (LNode & { t: "svg" }) | SvgText | null; inline?: Inline; ink?: SvgInk }> = [{ tag: "#root", node: root }];
  const top = () => stack[stack.length - 1];
  const addChild = (n: LNode) => {
    const p = top().node;
    if (p === null) return; // inside an ignored tag (already reported)
    if (p.t === "box") p.children.push(n);
    else issues.push({ code: "tag", message: p.t === "svg" ? "<svg> の中には図形（rect・circle・path など）と <text> だけ置けます" : "見出し・段落の中には要素を置けません（div の中に並べてください）" });
  };
  for (const tk of tokenize(src, issues)) {
    if (tk.k === "text") {
      const p = top().node;
      const spot = { start: tk.start, end: tk.end, style: { ...top().inline } };
      if (p && p.t === "text") {
        (p.runs ??= []).push({ text: tk.text, ...top().inline });
        texts.find((x) => x.node === p)?.spots.push(spot);
      }
      else if (p && p.t === "svgtext") {
        addSvgText(p, tk.text, top().ink!);
        if (tk.text.trim()) texts.find((x) => x.svg === p)?.spots.push({ ...spot, style: top().ink!.bold ? { bold: true } : {} });
      }
      else if (!tk.text.trim()) continue;
      else if (p && p.t === "svg") issues.push({ code: "tag", message: "<svg> の中の文字は <text x=\"…\" y=\"…\"> で囲んでください（描きません）" });
      else if (p && p.t === "box") {
        const node: LNode & { t: "text" } = { t: "text", tag: "p", text: tk.text.trim(), style: {} };
        p.children.push(node);
        texts.push({ node, at: tk.start, spots: [spot] });
      }
      continue;
    }
    if (tk.k === "close") {
      const at = stack.map((e) => e.tag).lastIndexOf(tk.tag);
      if (at <= 0) { issues.push({ code: "parse", message: `対応する開始タグがありません: </${tk.tag}>` }); continue; }
      if (at !== stack.length - 1) issues.push({ code: "parse", message: `閉じタグの順が違います: </${tk.tag}>` });
      const closed = tags.find((x) => x.node === stack[at].node);
      if (closed) closed.outerEnd = tk.end;
      const done = stack[at];
      if (done.tag === "text" && done.node?.t === "svgtext") closeSvgText(done.node);
      stack.length = at;
      continue;
    }
    if (tk.k === "diagram") {
      const style = parseStyle(tk.attrs.style ?? "", issues);
      for (const a of Object.keys(tk.attrs)) if (a !== "style") issues.push({ code: "attr", message: `使えない属性です（無視しました）: <diagram ${a}>` });
      if (Object.keys(style).some((k) => !DIAGRAM_STYLE.has(k))) issues.push({ code: "css", message: "<diagram> の style に書けるのは width・height・flex だけです（ほかは無視しました）" });
      addChild({ t: "diagram", yaml: tk.yaml, style });
      continue;
    }
    const parent = top().node;
    if (parent?.t === "svgtext") {
      const svg = drawn[drawn.length - 1]?.svg;
      if (tk.tag === "tspan") { drawn.push({ svg, item: parent, tag: tk.tag, attrs: tk.attrs, start: tk.start, end: tk.end }); const ink = openTspan(parent, tk.attrs, issues, top().ink!); if (!tk.self) stack.push({ tag: "tspan", node: parent, ink }); }
      else { issues.push({ code: "tag", message: `<text> の中に置けるのは <tspan> だけです（無視しました）: <${tk.tag}>` }); if (!tk.self) stack.push({ tag: tk.tag, node: null }); }
      continue;
    }
    if (parent?.t === "svg" && tk.tag === "text") {
      const { node, ink } = openSvgText(tk.attrs, issues);
      parent.shapes.push(node);
      drawn.push({ svg: parent, item: node, tag: tk.tag, attrs: tk.attrs, start: tk.start, end: tk.end });
      if (!tk.self) { stack.push({ tag: "text", node, ink }); texts.push({ node: parent, svg: node, at: tk.end, spots: [] }); }
      continue;
    }
    if (parent?.t === "svg" && (tk.tag === "defs" || tk.tag === "marker")) { // arrowheads are PowerPoint's own (marker-end), so their outline is not read
      const end = src.indexOf(`</${tk.tag}>`, tk.end);
      const inner = end < 0 ? "" : src.slice(tk.end, end);
      if (tk.tag === "defs" && /<(?!marker\b|!--)[a-z]/i.test(inner.replace(/<marker\b[\s\S]*?<\/marker>/gi, ""))) issues.push({ code: "tag", message: "<defs> の中で使えるのは <marker>（矢印）だけです（ほかは無視しました）" });
      if (!tk.self) stack.push({ tag: tk.tag, node: null });
      continue;
    }
    if (parent === null && stack.some((e) => e.node === null && (e.tag === "defs" || e.tag === "marker"))) { // inside a marker: see above
      if (!tk.self) stack.push({ tag: tk.tag, node: null });
      continue;
    }
    if (parent?.t === "svg") { // #856: inside a drawing only shapes are allowed
      const shape = SVG_SHAPE_TAGS.has(tk.tag) ? svgShape(tk.tag, tk.attrs, issues) : (issues.push({ code: "tag", message: `<svg> の中では使えないタグです（無視しました）: <${tk.tag}>` }), undefined);
      if (shape) { parent.shapes.push(shape); drawn.push({ svg: parent, item: shape, tag: tk.tag, attrs: tk.attrs, start: tk.start, end: tk.end }); }
      if (!tk.self) stack.push({ tag: tk.tag, node: null });
      continue;
    }
    if (parent?.t === "text" && INLINE_TAGS.has(tk.tag)) { // #857: a styled stretch inside a heading/paragraph
      const st = tk.tag === "span" ? parseStyle(tk.attrs.style ?? "", issues) : {};
      for (const a of Object.keys(tk.attrs)) if (!(tk.tag === "span" && a === "style")) issues.push({ code: "attr", message: `使えない属性です（無視しました）: <${tk.tag} ${a}>` });
      const add: Inline = tk.tag === "strong" || tk.tag === "b" ? { bold: true } : tk.tag === "em" || tk.tag === "i" ? { italic: true } : { ...(st.bold !== undefined ? { bold: st.bold } : {}), ...(st.color ? { color: st.color } : {}) };
      if (!tk.self) stack.push({ tag: tk.tag, node: parent, inline: { ...top().inline, ...add } });
      continue;
    }
    const style = parseStyle(tk.attrs.style ?? "", issues);
    if (tk.tag === "img") { const n = imgNode(tk.attrs, style, issues); if (n) addChild(n); continue; }
    if (tk.tag === "svg") {
      const n = svgNode(tk.attrs, style, issues);
      if (n) addChild(n);
      if (!tk.self) stack.push({ tag: "svg", node: n ?? null });
      continue;
    }
    for (const a of Object.keys(tk.attrs)) if (a !== "style" && !(tk.tag === "icon" && a === "name")) issues.push({ code: "attr", message: `使えない属性です（無視しました）: <${tk.tag} ${a}>` });
    if (tk.tag === "div") {
      const node: LNode & { t: "box" } = { t: "box", style, children: [] };
      addChild(node);
      tags.push({ node, start: tk.start, end: tk.end, outerEnd: tk.end });
      if (!tk.self) stack.push({ tag: "div", node });
    } else if (TEXT_TAGS.has(tk.tag)) {
      const node: LNode & { t: "text" } = { t: "text", tag: tk.tag as "p", text: "", style };
      addChild(node);
      if (!tk.self) {
        stack.push({ tag: tk.tag, node });
        texts.push({ node, at: tk.end, spots: [] });
      }
    } else if (tk.tag === "icon") {
      if (!tk.attrs.name) issues.push({ code: "icon", message: "<icon> には name（lucide のアイコン名）が要ります" });
      else {
        if (style.full) issues.push({ code: "css", message: "<icon> の大きさは px で書いてください（100% は無視しました）" });
        const node: LNode & { t: "icon" } = { t: "icon", name: tk.attrs.name.toLowerCase(), style };
        addChild(node);
        tags.push({ node, start: tk.start, end: tk.end, outerEnd: tk.end });
      }
    } else {
      issues.push({ code: "tag", message: `使えないタグです（中身ごと無視しました）: <${tk.tag}>` });
      if (!tk.self) stack.push({ tag: tk.tag, node: null });
    }
  }
  if (stack.length > 1) issues.push({ code: "parse", message: `閉じていないタグがあります: <${top().tag}>` });
  normalizeText(root);
  return { root, issues, texts, tags, drawn };
}

/** #1069: the YAML of every `<diagram>` in a ```layout source, in order. */
export function layoutBlockDiagrams(src: string): string[] {
  const walk = (n: LNode): string[] => (n.t === "diagram" ? [n.yaml] : n.t === "box" ? n.children.flatMap(walk) : []);
  return walk(parseLayoutBlock(src).root);
}

/** #1068: the block with the YAML of its `index`-th `<diagram>` replaced, at the indent it stands in; null when the
 *  result would not read back as that YAML (a text holding `</diagram>`). */
export function setLayoutBlockDiagram(src: string, index: number, yaml: string): string | null {
  const tok = tokenize(src, []).filter((tk) => tk.k === "diagram")[index];
  if (!tok) return null;
  const raw = src.slice(tok.start, tok.end);
  const lead = /^(?:[ \t]*\r?\n)?/.exec(raw)![0];
  const indent = /^[ \t]*/.exec(raw.slice(lead.length))![0];
  const body = yaml.trimEnd().split("\n").map((l) => (l === "" ? l : indent + l)).join("\n");
  const next = src.slice(0, tok.start) + lead + body + raw.slice(raw.trimEnd().length) + src.slice(tok.end);
  return layoutBlockDiagrams(next)[index] === yaml.trimEnd() ? next : null;
}
