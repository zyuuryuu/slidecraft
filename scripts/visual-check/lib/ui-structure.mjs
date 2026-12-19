/**
 * ui-structure.mjs — tier 1 for screens: Playwright's accessibility snapshot (roles, names, states
 * as YAML text) and a line diff against a baseline, so an AI reads "button 'Export' disappeared"
 * instead of a 1,200-token screenshot.
 */

/** Accessibility snapshot of `selector` (default body) as YAML text. */
export async function ariaText(page, selector = "body") {
  return (await page.locator(selector).first().ariaSnapshot()).trim();
}

/** Minimal LCS line diff → ["- old", "+ new"] lines only (context dropped to save tokens). */
export function lineDiff(a, b, { maxLines = 60 } = {}) {
  const A = a.split("\n"), B = b.split("\n");
  // trim common prefix/suffix first: snapshots usually differ in a small window
  let s = 0;
  while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let ea = A.length, eb = B.length;
  while (ea > s && eb > s && A[ea - 1] === B[eb - 1]) { ea--; eb--; }
  const a2 = A.slice(s, ea), b2 = B.slice(s, eb);
  if (a2.length * b2.length > 4_000_000) return [`(diff too large: ${a2.length} vs ${b2.length} lines changed)`];
  const dp = Array.from({ length: a2.length + 1 }, () => new Uint32Array(b2.length + 1));
  for (let i = a2.length - 1; i >= 0; i--) for (let j = b2.length - 1; j >= 0; j--) dp[i][j] = a2[i] === b2[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0, j = 0;
  while (i < a2.length || j < b2.length) {
    if (i < a2.length && j < b2.length && a2[i] === b2[j]) { i++; j++; }
    else if (j < b2.length && (i >= a2.length || dp[i][j + 1] > dp[i + 1][j])) out.push(`+ ${b2[j++]}`);
    else out.push(`- ${a2[i++]}`);
  }
  return out.length > maxLines ? [...out.slice(0, maxLines), `… (${out.length - maxLines} more changed lines)`] : out;
}
