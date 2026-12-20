/**
 * sweep.ts — #830 の 2: 同梱テンプレ × サンプル原稿の総当たりで、書き出した PPTX に規則チェックを回す。
 *
 * MCP の単独モードと同じ経路（newProject → 自動分割など → exportPptxBytes）で書き出し、
 * scripts/visual-check の checkDeck（はみ出し・重なり・小さい文字・文字あふれの推定 ほか）を当てる。
 * 同じスライドに get_deck_issues の診断が出ているかも並べる＝「アプリの診断が拾っていない崩れ」を探すのが目的。
 * 規則は推定を含むので、結果は Issue 化の前に必ず目で確かめる（visual-check の段 4 で切り出して見る）。
 *
 * Usage:
 *   npx tsx scripts/visual-check/sweep.ts [--out <dir>] [--templates <substr,...>] [--samples <substr,...>] [--json]
 *   --out を付けると書き出した .pptx を残す（目で確かめる用）。標準出力は Markdown の要約（--json で JSON）。
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, join, basename } from "node:path";
import * as S from "../../src/mcp/session";
import { extractDeck } from "./lib/pptx-structure.mjs";
import { checkDeck } from "./lib/pptx-checks.mjs";

type Finding = { slide: number; rule: string; msg: string };
interface Cell { template: string; sample: string; slides: number; findings: Finding[]; diag: Record<number, string[]>; error?: string }

const ROOT = resolve(import.meta.dirname, "../..");
const args = process.argv.slice(2);
const opt = (k: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
const pick = (all: string[], filter?: string) => (filter ? all.filter((f) => filter.split(",").some((s) => f.includes(s))) : all);

const TPL_DIR = resolve(ROOT, "public/templates/slide");
const templates = pick(readdirSync(TPL_DIR).filter((f) => f.endsWith(".pptx")).sort(), opt("templates"));
const samples = pick(readdirSync(resolve(ROOT, "samples")).filter((f) => /^(deck|manuscript)-.*\.md$/.test(f)).sort(), opt("samples"));
const outDir = opt("out");
if (outDir) mkdirSync(outDir, { recursive: true });

const short = (t: string) => t.replace(/_TemplateOnly\.pptx$/, "");
/** get_deck_issues ids that speak about the same kind of problem as a visual-check rule. */
const RELATED: Record<string, string[]> = {
  OVERLAP: ["visual-collision", "visual-shadowed-content", "unbound-content"],
  TEXT_OVERFLOW_EST: ["body-overflow", "title-overflow", "table-overflow", "kpi-value-overflow", "diagram-node-shrink", "long-bullet"],
  SMALL_FONT: ["diagram-node-shrink", "density-target"],
  OFF_SLIDE: ["visual-collision"],
};
const cells: Cell[] = [];
for (const t of templates) {
  const tpl = readFileSync(join(TPL_DIR, t));
  for (const m of samples) {
    const cell: Cell = { template: short(t), sample: basename(m, ".md"), slides: 0, findings: [], diag: {} };
    try {
      const s = S.createSession(null);
      await S.newProject(s, tpl, readFileSync(resolve(ROOT, "samples", m), "utf8"));
      for (const d of S.getDiagnostics(s).issues) (cell.diag[d.slideIndex + 1] ??= []).push(d.id ?? d.level);
      const { bytes } = await S.exportPptxBytes(s, "skip");
      if (outDir) writeFileSync(join(outDir, `${cell.template}__${cell.sample}.pptx`), bytes);
      const deck = extractDeck(bytes);
      cell.slides = deck.slides.length;
      cell.findings = checkDeck(deck);
    } catch (e) {
      cell.error = String(e instanceof Error ? e.message : e).split("\n")[0];
    }
    cells.push(cell);
  }
}

if (args.includes("--json")) {
  console.log(JSON.stringify(cells, null, 2));
} else {
  const rules = [...new Set(cells.flatMap((c) => c.findings.map((f) => f.rule)))].sort();
  const lines: string[] = [];
  lines.push(`# visual-check sweep — ${templates.length} templates × ${samples.length} samples`, "");
  lines.push(`| rule | findings | cells | slide also has a related get_deck_issues diagnostic |`, `| --- | ---: | ---: | ---: |`);
  for (const r of rules) {
    const fs = cells.flatMap((c) => c.findings.filter((f) => f.rule === r).map((f) => ({ c, f })));
    const withDiag = fs.filter(({ c, f }) => (c.diag[f.slide] ?? []).some((id) => (RELATED[r] ?? []).includes(id))).length;
    lines.push(`| ${r} | ${fs.length} | ${new Set(fs.map(({ c }) => `${c.template}/${c.sample}`)).size} | ${withDiag} |`);
  }
  const errs = cells.filter((c) => c.error);
  if (errs.length) { lines.push("", "## errors"); for (const c of errs) lines.push(`- ${c.template} / ${c.sample}: ${c.error}`); }
  lines.push("", "## findings (slide numbers are 1-based; [diag: …] = get_deck_issues ids on the same slide)");
  for (const c of cells) {
    if (!c.findings.length) continue;
    lines.push("", `### ${c.template} / ${c.sample} (${c.slides} slides)`);
    for (const f of c.findings) {
      const d = c.diag[f.slide];
      lines.push(`- s${f.slide} ${f.rule} ${f.msg}${d ? ` [diag: ${[...new Set(d)].join(", ")}]` : ""}`);
    }
  }
  console.log(lines.join("\n"));
}
