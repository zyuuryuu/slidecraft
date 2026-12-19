/**
 * pptx-checks.mjs — tier 1/2 for PPTX without an AI: fixed rules over extractDeck() output, a compact
 * text rendering of the deck (what an AI reads instead of a screenshot), and a baseline diff.
 * Rules are heuristics with explicit thresholds; every finding names slide, shape and the numbers.
 */

const TOL_IN = 0.02; // geometry tolerance (inches) — below this, a move is rounding noise
export const RULES = {
  minFontPt: 10, // SMALL_FONT below this for top-level text
  minFigureFontPt: 8, // …and below this inside a group (figure labels: axis ticks, legends)
  overlapMinRatio: 0.05, // OVERLAP when the shared area ≥ 5% of the smaller box
  overflowRatio: 1.15, // TEXT_OVERFLOW_EST when estimated text height ≥ 115% of the box
};

const isCjk = (ch) => /[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch);
/** Estimated text height (inches) at size pt in a box of width w — CJK = 1em, others ≈ 0.55em. */
export function estimateTextHeight(text, pt, w, insetIn = 0.2) {
  const usable = Math.max(0.1, w - insetIn);
  const emIn = pt / 72;
  let lines = 0;
  for (const para of text.split("\n")) {
    let width = 0;
    for (const ch of para) width += (isCjk(ch) ? 1 : 0.55) * emIn;
    lines += Math.max(1, Math.ceil(width / usable));
  }
  return lines * emIn * 1.2 + 0.1;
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
      if (s.text && s.kind === "shape" && s.autofit !== "shape") {
        const pt = s.sizes.length ? Math.max(...s.sizes) : null;
        const scale = s.autofit?.startsWith("norm:") ? parseFloat(s.autofit.slice(5)) / 100 : 1;
        if (pt) {
          const need = estimateTextHeight(s.text, pt * scale, b.w);
          if (need >= b.h * rules.overflowRatio) add("TEXT_OVERFLOW_EST", `${label(s)} needs ~${need.toFixed(2)}in at ${r1(pt * scale)}pt, box is ${b.h}in tall`);
        }
      }
    }
    // One line per slide, not per shape: a chart's 12 tick labels are one finding.
    if (small.length) {
      const pts = [...new Set(small.map((x) => x.pt))].sort((a, b) => a - b).join("/");
      add("SMALL_FONT", `${small.length} text shape(s) at ${pts}pt (min ${small[0].min}pt): ${small.slice(0, 3).map((x) => label(x.s)).join(", ")}${small.length > 3 ? " …" : ""}`);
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
