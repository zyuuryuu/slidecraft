/**
 * layout-block-svg-text.ts — `<text>` / `<tspan>` inside a ```layout drawing (ADR-0044 D5), written as in SVG: `x`/`y` is
 * the anchor on the baseline, `text-anchor` and `dominant-baseline` say how the text sits on it, and a `<tspan>` with
 * `x`, `y` or `dy` starts a new line. `font-size` is in viewBox units (it scales with the drawing) or one of the
 * block's steps (`small` … `xx-large`, which follow the template). Pure (R2).
 */
import { parseColor, type ColorRef } from "./layout-block-color";
import type { FontStep, LIssue, TextPart } from "./layout-block-parse";

/** Font size: a step of the template's body size, or viewBox units. */
export type SvgFontSize = FontStep | number;
export interface SvgLine {
  /** viewBox units; absent = where the line before it is. */
  x?: number;
  y?: number;
  dy?: { v: number; em: boolean };
  size: SvgFontSize;
  bold: boolean;
  fill?: ColorRef;
  parts: TextPart[];
}
export interface SvgText {
  t: "svgtext";
  anchor: "start" | "middle" | "end";
  baseline: "alphabetic" | "middle" | "hanging";
  lines: SvgLine[];
}
/** What a `<text>` or `<tspan>` hands down to what is written inside it. */
export interface SvgInk { size: SvgFontSize; bold: boolean; fill?: ColorRef }

const STEPS: readonly string[] = ["small", "medium", "large", "x-large", "xx-large"];
const ANCHORS: readonly string[] = ["start", "middle", "end"];
const BASELINES: Record<string, SvgText["baseline"]> = { auto: "alphabetic", alphabetic: "alphabetic", baseline: "alphabetic", middle: "middle", central: "middle", hanging: "hanging", "text-before-edge": "hanging" };
const NUM = /^[-+]?(?:\d+\.?\d*|\.\d+)(px)?$/;

/** Read the attributes of a `<text>` / `<tspan>`; anything else is reported. */
function read(tag: string, attrs: Record<string, string>, issues: LIssue[], from: SvgInk, onlyLine: readonly string[]) {
  const ink: SvgInk = { ...from };
  const at: { x?: number; y?: number; dy?: SvgLine["dy"] } = {};
  let anchor: SvgText["anchor"] | undefined, baseline: SvgText["baseline"] | undefined;
  for (const [k, raw] of Object.entries(attrs)) {
    const v = raw.trim(), lower = v.toLowerCase();
    let ok = !onlyLine.includes(k);
    if (ok) switch (k) {
      case "x": case "y": ok = NUM.test(lower); if (ok) at[k] = parseFloat(lower); break;
      case "dy": { const em = /^[-+]?(?:\d+\.?\d*|\.\d+)em$/.test(lower); ok = em || NUM.test(lower); if (ok) at.dy = { v: parseFloat(lower), em }; break; }
      case "text-anchor": ok = ANCHORS.includes(lower); if (ok) anchor = lower as SvgText["anchor"]; break;
      case "dominant-baseline": ok = lower in BASELINES; if (ok) baseline = BASELINES[lower]; break;
      case "font-size": ok = STEPS.includes(lower) || (NUM.test(lower) && parseFloat(lower) > 0); if (ok) ink.size = STEPS.includes(lower) ? (lower as FontStep) : parseFloat(lower); break;
      case "font-weight": ok = /^(normal|bold|[1-9]00)$/.test(lower); if (ok) ink.bold = lower === "bold" || Number(lower) >= 600; break;
      case "fill": {
        const c = parseColor(v);
        if (c) ink.fill = c; else issues.push({ code: "color", message: `色はテーマの値（var(--accent1) など）だけ使えます: <${tag} fill="${v}">` });
        break;
      }
      default: ok = false;
    }
    if (!ok) issues.push({ code: "attr", message: `使えない属性です（無視しました）: <${tag} ${k}="${v}">` });
  }
  return { ink, at, anchor, baseline };
}

export function openSvgText(attrs: Record<string, string>, issues: LIssue[]): { node: SvgText; ink: SvgInk } {
  const r = read("text", attrs, issues, { size: "medium", bold: false }, []);
  return { node: { t: "svgtext", anchor: r.anchor ?? "start", baseline: r.baseline ?? "alphabetic", lines: [{ x: r.at.x ?? 0, y: r.at.y ?? 0, dy: r.at.dy, size: r.ink.size, bold: r.ink.bold, fill: r.ink.fill, parts: [] }] }, ink: r.ink };
}

const blank = (l: SvgLine) => l.parts.every((p) => !p.text.trim());

/** A `<tspan>`: with a position it starts a line, without one it is a stretch of the line it stands in. */
export function openTspan(node: SvgText, attrs: Record<string, string>, issues: LIssue[], from: SvgInk): SvgInk {
  const starts = "x" in attrs || "y" in attrs || "dy" in attrs;
  const r = read("tspan", attrs, issues, from, starts ? ["text-anchor", "dominant-baseline"] : ["text-anchor", "dominant-baseline", "font-size"]);
  if (!starts) return r.ink;
  const line: SvgLine = { ...r.at, size: r.ink.size, bold: r.ink.bold, fill: r.ink.fill, parts: [] };
  const last = node.lines[node.lines.length - 1];
  if (blank(last)) { // the first line, placed by its own tspan: its dy adds to the text's
    const dy = !line.dy ? last.dy : !last.dy || last.dy.em !== line.dy.em ? line.dy : { v: last.dy.v + line.dy.v, em: line.dy.em };
    node.lines[node.lines.length - 1] = { ...line, x: line.x ?? last.x, y: line.y ?? last.y, dy };
  } else node.lines.push(line);
  return r.ink;
}

/** Characters inside a `<text>`, in the ink of the tag they stand in. */
export function addSvgText(node: SvgText, text: string, ink: SvgInk): void {
  const line = node.lines[node.lines.length - 1];
  line.parts.push({ text, ...(ink.bold !== line.bold ? { bold: ink.bold } : {}), ...(ink.fill && ink.fill !== line.fill ? { color: ink.fill } : {}) });
}

/** Trim each line and drop the empty ones; a dropped line still moves the ones after it. */
export function closeSvgText(node: SvgText): void {
  for (const l of node.lines) {
    if (l.parts.length === 0) continue;
    l.parts[0].text = l.parts[0].text.trimStart();
    const end = l.parts[l.parts.length - 1];
    end.text = end.text.trimEnd();
    l.parts = l.parts.filter((p) => p.text !== "");
  }
}
