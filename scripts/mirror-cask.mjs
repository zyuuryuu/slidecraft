// mirror-cask.mjs — copy the canonical Homebrew cask into a checkout of the tap repo (Issue #288).
//
// The canonical cask lives here (packaging/homebrew/Casks/alledito.rb); `brew install` actually
// reads the copy in the tap repo `zyuuryuu/homebrew-slidecraft` (Casks/alledito.rb). On a release
// publish, .github/workflows/cask-mirror.yml runs update-cask.mjs (write the new sha256), then
// verify-cask.mjs (hard gate against the published SHA256SUMS), then this script against a fresh
// clone of the tap, then commits + pushes the tap. This script only decides and writes the file;
// git is the workflow's job.
//
// The app was called SlideCraft up to 0.6.0 (ADR-0055), and the tap served Casks/slidecraft.rb. The first mirror
// of the new cask removes that file and lists the rename in cask_renames.json, Homebrew's own mechanism. It does
// not switch people over by itself: Homebrew trusts a tap's casks by name, so whoever installed `slidecraft` has
// to trust `alledito` once and migrate (`brew trust`, `brew migrate`; the guide has the commands).
//
//   node scripts/mirror-cask.mjs <tap-dir>             # write <tap-dir>/Casks/alledito.rb
//   node scripts/mirror-cask.mjs <tap-dir> --dry-run   # print the planned change, write nothing
//
// Refuses (exit 1, never-silent) a canonical cask with no version / an unexpected sha256 count, and a
// downgrade of what the tap already serves. Same exitCode-and-unwind convention as update-cask.mjs.
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { compareVersions, parseCaskShas, parseCaskVersion } from "./update-cask.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const canonicalPath = join(here, "..", "packaging", "homebrew", "Casks", "alledito.rb");
/** Path of the cask inside the tap repo (Homebrew's `Casks/<token>.rb` convention). */
export const TAP_CASK_PATH = join("Casks", "alledito.rb");
/** The cask's path under the former name; removed from the tap (two casks for one app would conflict). */
export const FORMER_TAP_CASK_PATH = join("Casks", "slidecraft.rb");
/** Homebrew reads cask renames from this file at the tap's root. */
export const TAP_RENAMES_PATH = "cask_renames.json";

/** cask_renames.json with our rename in it (other entries kept). Pure; `text` is the current file or null. */
export function withCaskRename(text) {
  const renames = { ...(text === null ? {} : JSON.parse(text)), slidecraft: "alledito" };
  return JSON.stringify(renames, null, 2) + "\n";
}

const fields = (text) => ({ version: parseCaskVersion(text), shas: parseCaskShas(text) });

/**
 * Decide what the tap's cask becomes. Pure (no I/O): `tapText` is the tap's current cask, or null
 * when the tap has none yet. The tap copy is the canonical cask byte-for-byte (the canonical file's
 * header already says it is the source of truth for the mirror).
 *
 * @returns {{ ok: false, reason: string }
 *   | { ok: true, changed: boolean, content: string, from: {version: string|null, shas: string[]}|null,
 *       to: {version: string, shas: string[]}, summary: string, commitMessage: string }}
 */
export function planTapUpdate(canonicalText, tapText) {
  const to = fields(canonicalText);
  if (!to.version) return { ok: false, reason: 'canonical cask has no version "…" line — check the template' };
  if (to.shas.length < 1 || to.shas.length > 2) {
    return { ok: false, reason: `canonical cask must carry 1 or 2 sha256 lines, found ${to.shas.length}` };
  }
  const from = tapText === null ? null : fields(tapText);
  if (from?.version) {
    const cmp = compareVersions(to.version, from.version);
    if (Number.isNaN(cmp)) {
      return { ok: false, reason: `cannot order versions "${from.version}" (tap) and "${to.version}" (canonical) — refusing to guess` };
    }
    if (cmp < 0) {
      return { ok: false, reason: `refusing to downgrade the tap from ${from.version} to ${to.version}` };
    }
  }
  const base = { ok: true, content: canonicalText, from, to, commitMessage: `alledito ${to.version}` };
  if (tapText === canonicalText) {
    return { ...base, changed: false, summary: `tap cask already up to date (version ${to.version})` };
  }
  const lines = [];
  if (from === null) lines.push(`new cask: version ${to.version}`);
  else if (from.version !== to.version) lines.push(`version ${from.version} → ${to.version}`);
  to.shas.forEach((sha, i) => {
    const old = from?.shas[i];
    if (old !== sha) lines.push(`sha256[${i}] ${old ?? "(none)"} → ${sha}`);
  });
  if (from !== null && lines.length === 0) lines.push("non-version/sha256 lines differ (template change)");
  return { ...base, changed: true, summary: lines.join("\n") };
}

function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const tapDir = args.find((a) => !a.startsWith("--"));
  if (!tapDir) {
    console.error("usage: node scripts/mirror-cask.mjs <tap-dir> [--dry-run]");
    process.exitCode = 1;
    return;
  }
  const readOrNull = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null);
  const target = join(tapDir, TAP_CASK_PATH);
  const former = join(tapDir, FORMER_TAP_CASK_PATH);
  // Until the rename reached the tap, the former cask is what it serves: the downgrade guard compares with that.
  const plan = planTapUpdate(readFileSync(canonicalPath, "utf8"), readOrNull(target) ?? readOrNull(former));
  if (!plan.ok) {
    console.error(`mirror-cask: ${plan.reason}`);
    process.exitCode = 1;
    return;
  }
  console.log(`${dryRun ? "[dry-run] " : ""}${target}:\n${plan.summary}`);
  const renamesPath = join(tapDir, TAP_RENAMES_PATH);
  const renames = withCaskRename(readOrNull(renamesPath));
  const renameDone = readOrNull(renamesPath) === renames && !existsSync(former);
  if (!renameDone) console.log(`rename: ${TAP_RENAMES_PATH} gets slidecraft → alledito, ${FORMER_TAP_CASK_PATH} goes`);
  if ((!plan.changed && renameDone) || dryRun) return;
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, plan.content);
  writeFileSync(renamesPath, renames);
  rmSync(former, { force: true });
  console.log(`Wrote ${target} (commit message: "${plan.commitMessage}")`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
