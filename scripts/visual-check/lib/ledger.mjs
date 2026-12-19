/**
 * ledger.mjs — one JSON line per check: what the ladder showed the AI vs. the "look at every
 * screenshot" baseline. `vcheck report` sums it so the saving is a measured number, not a claim.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

/**
 * @typedef {{ ts: string, target: string, name: string, tier: number, verdict: string,
 *   textTokens: number, imageTokens: number, fullShotTokens: number, images: number, ms: number }} LedgerRow
 */

/** @param {string} file @param {Omit<LedgerRow,'ts'>} row */
export function appendLedger(file, row) {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, `${JSON.stringify({ ts: new Date().toISOString(), ...row })}\n`);
}

export function readLedger(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

export function summarize(rows) {
  const ladder = rows.reduce((a, r) => a + r.textTokens + r.imageTokens, 0);
  const full = rows.reduce((a, r) => a + r.fullShotTokens, 0);
  const byVerdict = {};
  for (const r of rows) byVerdict[r.verdict] = (byVerdict[r.verdict] ?? 0) + 1;
  return { checks: rows.length, ladderTokens: ladder, fullShotTokens: full, savedPct: full ? Math.round((1 - ladder / full) * 1000) / 10 : 0, byVerdict };
}
