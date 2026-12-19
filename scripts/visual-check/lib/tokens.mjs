/**
 * tokens.mjs — token estimates for the ledger (so each check records what it cost the AI).
 *
 * Images (exact rule for current Claude models, high-resolution tier — Opus/Sonnet 4.7+ / 5.x):
 * resized to fit 2576 px on the long edge AND 4784 visual tokens, then ceil(w/28) × ceil(h/28).
 * Text: ESTIMATE only (no tokenizer offline) — CJK ≈ 1 token/char, other text ≈ 1 token/4 chars.
 */

const PATCH = 28;
const MAX_EDGE = 2576;
const MAX_TOKENS = 4784;

const raw = (w, h) => Math.ceil(w / PATCH) * Math.ceil(h / PATCH);

/** Visual tokens for one image of w×h px as the model will see it. */
export function imageTokens(w, h) {
  if (w <= 0 || h <= 0) return 0;
  let s = Math.min(1, MAX_EDGE / Math.max(w, h));
  if (raw(w * s, h * s) > MAX_TOKENS) {
    // largest aspect-preserving scale within the token cap
    let lo = 0, hi = s;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (raw(Math.round(w * mid), Math.round(h * mid)) <= MAX_TOKENS) lo = mid; else hi = mid;
    }
    s = lo;
  }
  return raw(Math.round(w * s), Math.round(h * s));
}

/** Rough text-token estimate (labelled "est" wherever shown). */
export function textTokens(text) {
  let cjk = 0, other = 0;
  for (const ch of text) {
    if (/[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(ch)) cjk++; else other++;
  }
  return cjk + Math.ceil(other / 4);
}
