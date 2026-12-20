/**
 * match-boxes.mjs — pair the preview's text boxes with the PPTX's by their text, then report where the
 * two renderings disagree. Pure (no DOM, no I/O) so it is unit-tested.
 */

/** @typedef {{x:number,y:number,w:number,h:number}} Box */
/** @typedef {{text:string, box:Box, overflow:boolean, glyph?:boolean}} TextBox  glyph: box is the ink of an SVG <text>, not a frame */

/** Matching key: text without list numbering at line starts, whitespace, bullets, table separators; first 16 characters. */
export const textKey = (t) => t.replace(/^\s*\d+[.)．]/gm, "").replace(/[\s⏎•・|\u200b]/g, "").slice(0, 16);

/** How far (inches) box a sticks out of box b; 0 when a lies inside b. */
export const outside = (a, b) => Math.max(0, b.x - a.x, b.y - a.y, a.x + a.w - (b.x + b.w), a.y + a.h - (b.y + b.h));

const fmt = (b) => `@${b.x.toFixed(2)},${b.y.toFixed(2)} ${b.w.toFixed(2)}x${b.h.toFixed(2)}`;
const clip = (t) => { const s = t.replace(/\s+/g, " ").trim(); return s.length > 24 ? `${s.slice(0, 24)}…` : s; };

/**
 * @param {TextBox[]} preview @param {TextBox[]} pptx @param {number} tol inches
 * @returns {{kind:string,msg:string}[]} BOX_MISMATCH / ONLY_PREVIEW / ONLY_PPTX / OVERFLOW_PREVIEW_ONLY / OVERFLOW_PPTX_ONLY
 */
export function matchBoxes(preview, pptx, tol = 0.1) {
  const out = [];
  const pool = pptx.map((p) => ({ ...p, key: textKey(p.text), used: false }));
  for (const v of preview) {
    const key = textKey(v.text);
    if (key.length < 2) continue; // page numbers, single glyphs: too ambiguous to pair
    const cand = pool.filter((p) => !p.used && p.key === key);
    if (!cand.length) { out.push({ kind: "ONLY_PREVIEW", msg: `"${clip(v.text)}" ${fmt(v.box)}` }); continue; }
    // nearest same-text shape (repeated labels: pair by distance)
    const d = (p) => Math.abs(p.box.x - v.box.x) + Math.abs(p.box.y - v.box.y);
    const p = cand.reduce((a, b) => (d(b) < d(a) ? b : a));
    p.used = true;
    const diff = v.glyph ? outside(v.box, p.box) : Math.max(Math.abs(p.box.x - v.box.x), Math.abs(p.box.y - v.box.y), Math.abs(p.box.w - v.box.w), Math.abs(p.box.h - v.box.h));
    if (diff > tol) out.push({ kind: "BOX_MISMATCH", msg: `"${clip(v.text)}" preview ${fmt(v.box)} vs pptx ${fmt(p.box)} (Δ${diff.toFixed(2)}in)` });
    if (v.overflow && !p.overflow) out.push({ kind: "OVERFLOW_PREVIEW_ONLY", msg: `"${clip(v.text)}" overflows its box in the preview, PPTX estimate says it fits ${fmt(p.box)}` });
    if (!v.overflow && p.overflow) out.push({ kind: "OVERFLOW_PPTX_ONLY", msg: `"${clip(v.text)}" fits in the preview, PPTX estimate says it overflows ${fmt(p.box)}` });
  }
  for (const p of pool) if (!p.used && p.key.length >= 2) out.push({ kind: "ONLY_PPTX", msg: `"${clip(p.text)}" ${fmt(p.box)}` });
  return out;
}
