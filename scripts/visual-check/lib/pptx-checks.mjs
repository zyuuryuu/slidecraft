/**
 * pptx-checks.mjs — tier 1/2 for PPTX without an AI: fixed rules over extractDeck() output, a compact
 * text rendering of the deck (what an AI reads instead of a screenshot), and a baseline diff.
 * Rules are heuristics with explicit thresholds; every finding names slide, shape and the numbers.
 */

import { contrast } from "./pptx-color.mjs";

const TOL_IN = 0.02; // geometry tolerance (inches) — below this, a move is rounding noise
export const RULES = {
  minFontPt: 10, // SMALL_FONT below this for top-level text
  minFigureFontPt: 8, // …and below this inside a group (figure labels: axis ticks, legends)
  overlapMinRatio: 0.05, // OVERLAP when the shared area ≥ 5% of the smaller box
  overflowRatio: 1.15, // TEXT_OVERFLOW_EST when estimated text height ≥ 115% of the box
  minContrast: 3, // LOW_CONTRAST below this WCAG ratio (3:1 = the large-text / graphics floor)
};

const isCjk = (ch) => /[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch);
/** Estimated text height (inches) at size pt in a box of width w — CJK = 1em, others ≈ 0.55em. */
/** The size a text shape is drawn at for fit checks: its largest own run size, else the inherited level-1 size. */
export const textPt = (s) => (s.sizes.length ? Math.max(...s.sizes) : s.baseSize ?? null);

/** Estimated height a text shape's text needs, at its drawn size (autofit scale applied); null when the size is
 *  unknown or PowerPoint resizes the shape itself. The one fit estimate (TEXT_OVERFLOW_EST and preview-vs-pptx). */
export function estimateFit(s) {
  if (!s.text || !s.box || s.kind !== "shape" || s.autofit === "shape") return null;
  const base = textPt(s);
  if (!base) return null;
  const pt = base * (s.autofit?.startsWith("norm:") ? parseFloat(s.autofit.slice(5)) / 100 : 1);
  // Horizontal insets narrow the lines (more wrapping); vertical ones are empty space INSIDE the frame that text
  // may run into without showing, so the visible-overflow measure is the text's own height against the frame.
  return { pt, need: estimateTextHeight(s.text, pt, s.wrap === false ? Infinity : s.box.w, s.inset?.x, 0) };
}

export function estimateTextHeight(text, pt, w, insetIn = 0.2, insetY = 0.1) {
  const usable = Math.max(0.01, w - insetIn);
  const emIn = pt / 72;
  let lines = 0;
  for (const para of text.split("\n")) {
    let width = 0;
    for (const ch of para) width += (isCjk(ch) ? 1 : 0.55) * emIn;
    lines += Math.max(1, Math.ceil(width / usable));
  }
  return lines * emIn * 1.2 + insetY;
}

const area = (b) => b.w * b.h;
function intersect(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
const label = (s) => `#${s.id}${s.ph ? `[${s.ph}]` : ""} "${(s.name || s.kind).slice(0, 24)}"`;

/** @returns {{slide:number, rule:string, msg:string}[]} */
export function checkDeck(deck, rules = RULES) {
  const out = [];
  for (const sl of deck.slides) {
    if (sl.hidden) continue;
    const add = (rule, msg) => out.push({ slide: sl.index, rule, msg });
    const boxed = sl.shapes.filter((s) => s.box);
    const small = [];
    for (const s of boxed) {
      const b = s.box;
      if (b.x < -TOL_IN || b.y < -TOL_IN || b.x + b.w > deck.slideW + TOL_IN || b.y + b.h > deck.slideH + TOL_IN) {
        add("OFF_SLIDE", `${label(s)} box ${fmtBox(b)} exceeds slide ${deck.slideW}x${deck.slideH}in`);
      }
      const min = s.group > 0 ? rules.minFigureFontPt : rules.minFontPt;
      if (s.text && s.sizes.some((p) => p < min)) small.push({ s, pt: Math.min(...s.sizes), min });
      const fit = estimateFit(s);
      if (fit && fit.need >= b.h * rules.overflowRatio) add("TEXT_OVERFLOW_EST", `${label(s)} needs ~${fit.need.toFixed(2)}in at ${r1(fit.pt)}pt, box is ${b.h}in tall`);
    }
    // One line per slide, not per shape: a chart's 12 tick labels are one finding.
    if (small.length) {
      const pts = [...new Set(small.map((x) => x.pt))].sort((a, b) => a - b).join("/");
      add("SMALL_FONT", `${small.length} text shape(s) at ${pts}pt (min ${small[0].min}pt): ${small.slice(0, 3).map((x) => label(x.s)).join(", ")}${small.length > 3 ? " …" : ""}`);
    }
    const low = lowContrast(sl, rules);
    if (low.length) {
      const worst = low.reduce((a, b) => (b.ratio < a.ratio ? b : a));
      add("LOW_CONTRAST", `${low.length} text shape(s) below ${rules.minContrast}:1, worst ${label(worst.s)} ${worst.s.color} on ${worst.bg}${worst.gradient ? " (gradient)" : ""} = ${worst.ratio.toFixed(2)}:1`);
    }
    if (!sl.shapes.some((s) => s.text)) add("NO_TEXT", "slide has no text at all");
    for (const s of sl.shapes) if (s.ph && !s.text && s.kind === "shape") add("EMPTY_PLACEHOLDER", `${label(s)} is an empty placeholder (shows prompt text in PowerPoint edit view)`);
    // Overlap among top-level content: text vs text / text vs table/chart/pic. Group members are a
    // composed figure (shapes-on-purpose), so only compare group 0 items.
    const content = boxed.filter((s) => s.group === 0 && (s.text || ["table", "chart", "pic", "frame", "figure"].includes(s.kind)));
    for (let i = 0; i < content.length; i++) {
      for (let j = i + 1; j < content.length; j++) {
        const a = content[i], c = content[j];
        if (!a.text && !c.text) continue;
        if (intendedOverlap(a, c) || intendedOverlap(c, a)) continue;
        const inter = intersect(a.box, c.box);
        if (inter >= Math.min(area(a.box), area(c.box)) * rules.overlapMinRatio) {
          add("OVERLAP", `${label(a)} and ${label(c)} share ${r1((inter / Math.min(area(a.box), area(c.box))) * 100)}% of the smaller box`);
        }
      }
    }
  }
  return out;
}

const r1 = (v) => Math.round(v * 10) / 10;
const contains = (o, i) => i.x >= o.x - TOL_IN && i.y >= o.y - TOL_IN && i.x + i.w <= o.x + o.w + TOL_IN && i.y + i.h <= o.y + o.h + TOL_IN;
/**
 * Overlaps that are the design, not a collision: a small figure (icon) drawn inside a text box
 * (card heading with its icon), and text laid fully on a picture (caption over a photo — legibility
 * there is LOW_CONTRAST's / the scrim's business, not OVERLAP's).
 */
function intendedOverlap(outer, inner) {
  if (!contains(outer.box, inner.box)) return false;
  if (outer.text && inner.kind === "figure" && !inner.text && area(inner.box) <= area(outer.box) * 0.25) return true;
  if (outer.kind === "pic" && inner.text) return true;
  return false;
}
const fmtBox = (b) => `@${b.x},${b.y} ${b.w}x${b.h}`;
const clip = (t, n) => (t.length > n ? `${t.slice(0, n)}…` : t);

/** Compact one-line-per-shape text of the deck (the AI-facing tier-1 view). */
export function formatDeck(deck, { textChars = 40 } = {}) {
  const lines = [`deck ${deck.slideW}x${deck.slideH}in, ${deck.slides.length} slides`];
  for (const sl of deck.slides) {
    lines.push(`s${sl.index}${sl.hidden ? " (hidden)" : ""} layout="${sl.layout}"`);
    for (const s of sl.shapes) {
      if (!s.text && s.group > 0) continue; // undecorated figure parts: counted below, not listed
      const pts = s.sizes.length ? ` ${[...new Set(s.sizes)].sort((a, b) => a - b).join("/")}pt` : "";
      const box = s.box ? ` ${fmtBox(s.box)}${s.inherited ? "(ph)" : ""}` : " (no box)";
      const txt = s.text ? ` "${clip(s.text.replace(/\n/g, "⏎"), textChars)}"` : "";
      lines.push(`  ${s.kind} ${label(s)}${box}${pts}${txt}`);
    }
    const parts = sl.shapes.filter((s) => !s.text && s.group > 0).length;
    if (parts) lines.push(`  (+${parts} untexted group parts)`);
  }
  return lines.join("\n");
}

/** Structural diff vs a baseline deck: only what changed, keyed by slide + shape id. */
export function diffDecks(base, cur) {
  const out = [];
  if (base.slideW !== cur.slideW || base.slideH !== cur.slideH) out.push(`slide size ${base.slideW}x${base.slideH} → ${cur.slideW}x${cur.slideH}`);
  if (base.slides.length !== cur.slides.length) out.push(`slide count ${base.slides.length} → ${cur.slides.length}`);
  const n = Math.min(base.slides.length, cur.slides.length);
  for (let i = 0; i < n; i++) {
    const a = base.slides[i], b = cur.slides[i];
    const p = `s${i + 1}`;
    if (a.layout !== b.layout) out.push(`${p} layout "${a.layout}" → "${b.layout}"`);
    const am = new Map(a.shapes.map((s) => [s.id, s])), bm = new Map(b.shapes.map((s) => [s.id, s]));
    for (const [id, s] of am) if (!bm.has(id)) out.push(`${p} removed ${label(s)}`);
    for (const [id, s] of bm) {
      const o = am.get(id);
      if (!o) { out.push(`${p} added ${label(s)}${s.box ? ` ${fmtBox(s.box)}` : ""}${s.text ? ` "${clip(s.text, 30)}"` : ""}`); continue; }
      if (o.box && s.box) {
        const moved = Math.abs(o.box.x - s.box.x) > TOL_IN || Math.abs(o.box.y - s.box.y) > TOL_IN;
        const resized = Math.abs(o.box.w - s.box.w) > TOL_IN || Math.abs(o.box.h - s.box.h) > TOL_IN;
        if (moved || resized) out.push(`${p} ${label(s)} ${fmtBox(o.box)} → ${fmtBox(s.box)}`);
      } else if (!!o.box !== !!s.box) out.push(`${p} ${label(s)} box ${o.box ? "lost" : "gained"}`);
      if (o.text !== s.text) out.push(`${p} ${label(s)} text "${clip(o.text, 30)}" → "${clip(s.text, 30)}"`);
      if (o.sizes.join() !== s.sizes.join()) out.push(`${p} ${label(s)} font ${[...new Set(o.sizes)].join("/") || "-"} → ${[...new Set(s.sizes)].join("/") || "-"}pt`);
      if (o.kind !== s.kind) out.push(`${p} ${label(s)} kind ${o.kind} → ${s.kind}`);
    }
  }
  return out;
}

/**
 * Text with an explicit colour against what is drawn under its centre: the nearest earlier filled
 * shape on the slide, else a filled layout/master decoration, else the slide background. A gradient
 * is judged by the stop the text reads worst on (#924). Pictures and other fills of unknown colour are
 * skipped (no finding rather than a guess).
 */
export function lowContrast(sl, rules = RULES) {
  const out = [];
  const inside = (b, x, y) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
  sl.shapes.forEach((s, i) => {
    if (!s.text || !s.color || !s.box) return;
    const cx = s.box.x + s.box.w / 2, cy = s.box.y + s.box.h / 2;
    let bg;
    if (s.fill) bg = s.fill; // text sits on its own fill
    for (let j = i - 1; bg === undefined && j >= 0; j--) {
      const u = sl.shapes[j];
      if (u.fill && u.box && inside(u.box, cx, cy)) bg = u.fill;
    }
    for (let j = sl.decorations.length - 1; bg === undefined && j >= 0; j--) {
      if (sl.decorations[j].fill && inside(sl.decorations[j].box, cx, cy)) bg = sl.decorations[j].fill;
    }
    if (bg === undefined) bg = sl.background;
    if (!bg || bg === "pic" || bg === "unknown") return;
    const gradient = Array.isArray(bg);
    const worst = (gradient ? bg : [bg]).map((c) => ({ bg: c, ratio: contrast(s.color, c) })).reduce((a, b) => (b.ratio < a.ratio ? b : a));
    if (worst.ratio < rules.minContrast) out.push({ s, gradient, ...worst });
  });
  return out;
}
