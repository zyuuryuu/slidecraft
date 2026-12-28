/**
 * group-overlay.ts — what a GROUP cell (card / step / kpi) draws BESIDE its placeholder text:
 *  - #400 a heading icon: `### :server: 可用性` → the built-in ICON_CATALOG glyph left of the heading,
 *    the heading text indented past it (the `:server:` token itself is not printed);
 *  - #401 a current-step frame: `<!-- step * -->` → a thin frame around that step's column.
 *
 * The icon token stays IN the heading text (IR unchanged → round-trip stable, the GUI group field keeps
 * it). splitHeadingIcon is the ONE recognizer: group-binding uses it both to strip the token from the
 * cell content and to place the icon, so the two cannot disagree (R8). Icons are drawn by the diagram
 * painter's paintIcon through the shared DrawTarget backends (SVG preview / PPTX export) — no second
 * icon renderer. Pure logic (R2).
 */
import type { DrawTarget, Box } from "./draw-target";
import type { Paragraph } from "./slide-schema";
import type { DecoRect, PlaceholderInfo } from "./template-loader";
import { normalizeIconName } from "./icon-catalog";
import { contrastRatio } from "./layout-block-paint";
import { textInsets } from "./text-insets";
import { paintIcon } from "./diagram-icons";

export interface OverlayIcon { name: string; phIdx: string; x: number; y: number; s: number; color: string; }
/** `radius` is set on a frame drawn along the edge of a card the template paints. */
export interface OverlayFrame extends Box { color: string; radius?: number }
/** Decorations for one grouped slide. `insets` = placeholder idx → the new left text inset (inches)
 *  that makes room for that cell's icon. `oneLine` = the boxes whose text must not wrap (a KPI value with little
 *  width to spare, title-fit's isTightLine). All empty ⇔ no icon token, current step or tight value. */
export interface GroupOverlay { icons: OverlayIcon[]; frames: OverlayFrame[]; insets: Map<string, number>; oneLine: Set<string>; }

export function emptyOverlay(): GroupOverlay {
  return { icons: [], frames: [], insets: new Map(), oneLine: new Set() };
}

/** Nothing to PAINT (`insets` / `oneLine` only change how a placeholder's own text is set). */
export function isEmptyOverlay(o: GroupOverlay): boolean {
  return o.icons.length === 0 && o.frames.length === 0 && o.insets.size === 0;
}

// `:name:` leading a heading. Its characters (letters/digits/_/-) never include a parseInline token
// start (` [ ~ *), and it is matched only inside a PLAIN first segment — so `**:server:**` etc. stay
// literal, and formatting after the token survives untouched.
const HEADING_ICON_RE = /^:([A-Za-z0-9_-]+):[ \t]*/;

/** The heading's built-in icon (canonical name, aliases/case resolved like diagram node icons) and the
 *  paragraph without the token — or null when the heading has no token or the name is unknown (the
 *  text then stays literal: a typo never makes content vanish). */
export function splitHeadingIcon(p: Paragraph): { icon: string; paragraph: Paragraph } | null {
  const [first, ...rest] = p.segments;
  if (!first || first.bold || first.italic || first.code || first.strike || first.href) return null;
  const m = HEADING_ICON_RE.exec(first.text);
  const icon = m ? normalizeIconName(m[1]) : undefined;
  if (!m || !icon) return null;
  const remain = first.text.slice(m[0].length);
  const segments = remain ? [{ ...first, text: remain }, ...rest] : rest;
  return { icon, paragraph: { ...p, segments: segments.length ? segments : [{ text: "" }] } };
}

// ── Geometry ──

const EMU_PER_IN = 914400;

function bodyPrOf(shapeXml: string): { anchor: string; lIns: number; tIns: number; bIns: number } {
  const { l, t, b } = textInsets(shapeXml);
  return { anchor: shapeXml.match(/<a:bodyPr\b[^>]*\sanchor="([^"]*)"/)?.[1] ?? "t", lIns: l, tIns: t, bIns: b };
}

/** Where a heading icon sits in placeholder `ph`: a square of ~1.1em at the text's left inset, centred
 *  on the FIRST line (or the box centre for an anchor="ctr" box), plus the new left inset (inches) that
 *  moves the text past it. Shared by preview and export (one geometry). */
export function headingIconGeometry(ph: PlaceholderInfo): { box: { x: number; y: number; s: number }; lIns: number } {
  const st = ph.style;
  const fs = st.fontSize > 0 ? st.fontSize : 18;
  const { anchor, lIns, tIns, bIns } = bodyPrOf(ph.shapeXml);
  const s = Math.max(0.05, Math.min((fs * 1.1) / 72, st.h));
  const lineH = (fs * 1.2) / 72;
  let y: number;
  if (anchor === "ctr") y = st.y + (st.h - s) / 2;
  else if (anchor === "b") y = st.y + st.h - bIns - lineH + (lineH - s) / 2;
  else y = st.y + tIns + (lineH - s) / 2;
  y = Math.min(Math.max(y, st.y), st.y + st.h - s);
  return { box: { x: st.x + lIns, y, s }, lIns: lIns + s * 1.35 };
}

/** Set the text's left inset (inches) on a placeholder shape's <a:bodyPr> — the export side of an
 *  icon cell's `insets` entry (the preview pads its text box by the same amount). */
export function withLeftInset(shapeXml: string, inches: number): string {
  const emu = Math.round(inches * EMU_PER_IN);
  return shapeXml.replace(/<a:bodyPr\b([^>]*?)(\/?)>/, (_m, attrs: string, close: string) => {
    const next = /\slIns="[^"]*"/.test(attrs) ? attrs.replace(/\slIns="[^"]*"/, ` lIns="${emu}"`) : `${attrs} lIns="${emu}"`;
    return `<a:bodyPr${next}${close}>`;
  });
}

/** Keep a placeholder's text on one line: `wrap="none"` on its <a:bodyPr> (the preview's `white-space: nowrap`).
 *  LibreOffice wraps a placeholder all the same, so centred text also gives up its side insets for width: it stays
 *  where it was. Text set to a side keeps them, or it would leave the edge it shares with its label. */
export function withNoWrap(shapeXml: string, align: string): string {
  const own = align === "ctr" ? /\s(?:wrap|lIns|rIns)="[^"]*"/g : /\swrap="[^"]*"/g;
  return shapeXml.replace(/<a:bodyPr\b([^>]*?)(\/?)>/, (_m, attrs: string, close: string) =>
    `<a:bodyPr${attrs.replace(own, "")} wrap="none"${align === "ctr" ? ' lIns="0" rIns="0"' : ""}${close}>`);
}

/** A frame around column `i` (its slots' union box), padded but kept clear of the other columns. */
export function frameAround(unions: Box[], i: number, color: string): OverlayFrame {
  const c = unions[i];
  const sep = (a: Box, b: Box) => Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w), b.y - (a.y + a.h), a.y - (b.y + b.h));
  const minSep = Math.min(Infinity, ...unions.filter((_, j) => j !== i).map((o) => sep(c, o)));
  const pad = Math.max(0.02, Math.min(0.08, 0.4 * minSep));
  return { x: c.x - pad, y: c.y - pad, w: c.w + 2 * pad, h: c.h + 2 * pad, color };
}

/** The frame of a marked card or option: along the edge of the panel the layout paints under `column`, in the heading's
 *  colour, or the text's where the heading would not show on the panel (white on a band of its own). Undefined when the
 *  layout paints no panel there. */
export function panelFrame(decorations: readonly DecoRect[], column: Box, inks: readonly string[]): OverlayFrame | undefined {
  const EPS = 0.05;
  const under = decorations.filter((d) => d.x <= column.x + EPS && d.x + d.w >= column.x + column.w - EPS && d.w < column.w * 1.5
    && d.h > column.h / 3 && d.y <= column.y + EPS && d.y + d.h > column.y);
  const p = under.sort((a, b) => a.w - b.w)[0];
  if (!p) return undefined;
  const color = inks.find((ink) => contrastRatio(ink, p.color) >= 3) ?? inks[inks.length - 1];
  return { x: p.x, y: p.y, w: p.w, h: Math.max(p.h, column.y + column.h - p.y), color, radius: p.radius ?? 0 }; // a panel grown for the slide reaches lower
}

/** The union box of placeholder styles. */
export function unionBox(boxes: Box[]): Box {
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** What a current-step frame goes round: the panel the column's slots sit on, else the slots themselves. */
export function columnBox(slots: Box, layout: { decorations?: readonly DecoRect[]; slidePanels?: readonly DecoRect[] }): Box {
  const cx = slots.x + slots.w / 2;
  const panel = [...(layout.slidePanels ?? []), ...(layout.decorations ?? [])].find((d) => d.panelXml && cx > d.x && cx < d.x + d.w && slots.y >= d.y - 0.01 && slots.y < d.y + d.h);
  return panel ? { x: panel.x, y: panel.y, w: panel.w, h: panel.h } : slots;
}

// ── Painter (shared by the SVG preview and the PPTX export) ──

const FRAME_LINE_PT = 1.5;
const PANEL_LINE_PT = 2.25;

export function paintGroupOverlay(dt: DrawTarget, o: GroupOverlay): void {
  for (const f of o.frames) {
    dt.shape(f.radius ? "rounded_rect" : "rect", { x: f.x, y: f.y, w: f.w, h: f.h }, {
      fill: null, line: { color: f.color, width: f.radius === undefined ? FRAME_LINE_PT : PANEL_LINE_PT }, ...(f.radius ? { rectRadius: f.radius } : {}),
    });
  }
  for (const ic of o.icons) {
    dt.beginGroup(); // one grabbable object per icon
    paintIcon(dt, ic.name, ic.x, ic.y, ic.s, ic.color);
    dt.endGroup();
  }
}
