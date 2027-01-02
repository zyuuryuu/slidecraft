/**
 * templates.ts — template PROVISIONING for the upstream AI (Theme 3, S2). Lets an AI that has no
 * .pptx bytes acquire one: create_template builds a fresh template from an AI-authored TemplateSpec,
 * and get_template_spec_guide teaches that spec's format. Both are session-INDEPENDENT (they mint a
 * template, they don't touch the open deck) and both work in stdio + host.
 *
 * harness-over-model (ADR-0014): the AI only PROPOSES the spec (name + fonts + a 9-colour palette);
 * the deterministic harness normalises it, fills gaps from the MIDNIGHT preset, contrast-guards the
 * text/background pairs, and writes the PPTX. Pure MCP-layer wiring over src/engine. See
 * docs/design/mcp-brushup.md §G.
 */
import { createHash } from "node:crypto";
import { parseTemplateSpecResponse, templateSpecSystemPrompt } from "../engine/template-spec-prompts";
import { writeTemplate, MIDNIGHT_PALETTE } from "../engine/template-writer";
import { loadTemplate } from "../engine/template-loader";
import { buildCatalog, assessTemplateHealth } from "../engine/template-catalog";
import { writePresetTemplate, TECHREPORT_PRESET, HANDOUT_PRESET, MAGAZINE_PRESET, PITCH_PRESET, EXECUTIVE_PRESET, CAMPAIGN_PRESET, type StylePreset } from "../engine/template-presets";
import { listScopedTemplates, readScopedTemplate, SCOPED_TEMPLATES_SUBDIR } from "./fs-scope";
import { GuardError } from "./guard-errors";
import { stripTemplateExt } from "../shared/template-file";
import type { TemplateStore, TemplateInfo } from "./host-core";

/** Build a template-only PPTX from an AI-authored TemplateSpec JSON (name + fonts + 9-colour palette;
 *  layouts default to the canonical 30). Missing/invalid fields fall back to the MIDNIGHT preset and
 *  low-contrast text pairs are deterministically fixed — so an EMPTY spec yields a usable starter,
 *  which is how a bare stdio AI bootstraps (create_template → use_template(templateId)). The
 *  written template is re-read through the normal loader to report `health`, and `notices` surfaces
 *  every deterministic fix (#12/#13 spirit). */
export async function createTemplate(specJson?: string) {
  const parse = parseTemplateSpecResponse(specJson && specJson.trim() ? specJson : "{}");
  if (!parse.ok) return { ok: false as const, error: parse.error };
  const bytes = await writeTemplate(parse.spec);
  const health = assessTemplateHealth(buildCatalog(await loadTemplate(bytes)));
  // Fail-closed: never hand back a structurally-unusable template (unreachable with the default 30
  // layouts, but load-bearing if a caller ever supplies TemplateSpec.layouts). Mirrors intake reject.
  if (health.status === "rejected") {
    const reason = health.findings.filter((f) => f.level === "block").map((f) => f.message).join(" ");
    return { ok: false as const, error: `生成したテンプレートが使用できません: ${reason}` };
  }
  return { ok: true as const, name: parse.spec.name, templateBase64: Buffer.from(bytes).toString("base64"), health, notices: parse.notices };
}

/** The specs of the templates made here, by templateId (ADR-0051 stage 2). The spec is kept, not the bytes: it is ~1KB and
 *  the same spec writes the same template. Shared by every connection of the process — a palette, nothing of a document. */
const madeSpecs = new Map<string, { spec: string; name: string }>();
const MADE_TEMPLATE_ID_PREFIX = "made:";
export const MADE_TEMPLATES_MAX = 100;

/** The create_template tool: the template is handed over by id. Its bytes (~50,000 tokens of base64, which the AI would
 *  have to write out again for new_project) only on request. */
export async function provideTemplate(specJson?: string, includeBase64 = false) {
  const made = await createTemplate(specJson);
  if (!made.ok) return made;
  const spec = specJson?.trim() || "{}";
  const templateId = MADE_TEMPLATE_ID_PREFIX + createHash("sha256").update(spec).digest("hex").slice(0, 12);
  madeSpecs.delete(templateId); // made again = the newest
  madeSpecs.set(templateId, { spec, name: made.name });
  if (madeSpecs.size > MADE_TEMPLATES_MAX) madeSpecs.delete(madeSpecs.keys().next().value!);
  const { templateBase64, ...rest } = made;
  return { ...rest, templateId, ...(includeBase64 ? { templateBase64 } : {}) };
}

async function resolveMadeTemplate(id: string): Promise<{ bytes: Uint8Array; name: string }> {
  const kept = madeSpecs.get(id);
  const made = kept && (await createTemplate(kept.spec));
  if (!made?.ok) throw new GuardError(`この templateId はもう使えません: ${id}（Alledito の再起動などで消えます。create_template をもう一度呼んでください）`, "unknown-template");
  return { bytes: new Uint8Array(Buffer.from(made.templateBase64, "base64")), name: made.name };
}

/** L3 guide — how to author the TemplateSpec create_template consumes, plus the MIDNIGHT preset values
 *  as a concrete starting palette to tweak (preset + override). Paired with create_template. */
export function getTemplateSpecGuide() {
  // Copy the shared MIDNIGHT_PALETTE const (codebase convention) so a caller can't alias/poison the
  // global default that every gap-filled createTemplate() falls back to.
  return { guide: templateSpecSystemPrompt(), presets: { midnight: { ...MIDNIGHT_PALETTE } } };
}

/** #298: the SOLO (no GUI, no `register_templates`) fallback for `list_templates`/`use_template` —
 *  so a bare stdio AI's natural first move ("list → pick → start") closes instead of hitting
 *  `template-registry-unavailable`. `midnight` mirrors the preset `get_template_spec_guide` documents
 *  and is minted by `createTemplate` (R8: no second generation path for the solo case). */
export interface BuiltinTemplateInfo {
  id: string;
  name: string;
  builtin: true;
}

/** #694 / #1121: ALL the built-in templates the GUI ships as TemplateOnly .pptx (BUILTIN_MASTERS) are pure engine output
 *  (`writePresetTemplate`, via scripts/gen-preset-templates.ts), so solo mode mints them from the
 *  same function instead of bundling the .pptx. ids, display names and order MUST equal the GUI's
 *  BUILTIN_MASTERS (useMasterRegistry.ts) — same id, same thing; the exported deck is byte-identical
 *  to the GUI route (agreement test: tests/mcp-solo-builtin-presets-694.test.ts). */
const SOLO_PRESETS: readonly { id: string; name: string; preset: StylePreset }[] = [
  { id: "builtin-gijutsu", name: "技術報告 スタンダード水色", preset: TECHREPORT_PRESET },
  { id: "builtin-koubunsho", name: "配布資料 公文書高密度", preset: HANDOUT_PRESET },
  { id: "builtin-magazine", name: "ビジュアルデッキ マガジン", preset: MAGAZINE_PRESET },
  { id: "builtin-pitch", name: "セールスピッチ Pitch", preset: PITCH_PRESET },
  { id: "builtin-executive", name: "エグゼクティブ Executive", preset: EXECUTIVE_PRESET },
  { id: "builtin-campaign", name: "マーケ Campaign", preset: CAMPAIGN_PRESET },
];

export const BUILTIN_TEMPLATES: BuiltinTemplateInfo[] = [
  { id: "midnight", name: "Midnight", builtin: true },
  ...SOLO_PRESETS.map(({ id, name }) => ({ id, name, builtin: true as const })),
];

/** The built-in template's PPTX bytes (or undefined for an unknown id). `midnight` goes through the
 *  exact same contrast-guard + MIDNIGHT-fallback harness as an explicit `create_template` call; a
 *  style preset through `writePresetTemplate` (the generator of the GUI's shipped file). */
export async function createBuiltinTemplate(id: string): Promise<Uint8Array | undefined> {
  const preset = SOLO_PRESETS.find((p) => p.id === id);
  if (preset) return writePresetTemplate(preset.preset);
  if (id !== "midnight") return undefined;
  const created = await createTemplate(); // no spec → MIDNIGHT preset (never "rejected" with the default 30 layouts)
  if (!created.ok) throw new Error(created.error);
  return new Uint8Array(Buffer.from(created.templateBase64, "base64"));
}

// ── #332 / proposal #1: scope-directory template discovery ── a GUI-less stdio client (Cursor, Claude
// Code CLI) has no register_templates push, so list_templates/use_template used to see ONLY the
// built-ins. When the server runs with `--root`, `<root>/templates/*.{pptx,potx}` is reflected into the
// registry too, so "list → pick → start" reaches the user's OWN templates without a GUI. The GUI's
// register_templates registry (collab) and this scope scan are independent paths that never coexist:
// --root only takes effect in SOLO mode (cli.ts ignores it while forwarding to a live host).

/** The `file:` id prefix a scope-discovered template carries — use_template routes on it to read the
 *  named file from `<root>/templates/` instead of minting a built-in. */
export const FILE_TEMPLATE_ID_PREFIX = "file:";

/** One `list_templates` row for a scope-discovered template. `path` mirrors the bare filename
 *  new_project(templatePath) already accepts, so a client can cross-reference the two entry points. */
export interface ScopedTemplateInfo {
  id: string;
  name: string;
  builtin: false;
  path: string;
}

/** Map bare filenames discovered under `<root>/templates/` to list_templates rows. Pure shaping — the
 *  fs readdir lives in fs-scope.listScopedTemplates. */
export function scopedTemplateInfos(filenames: string[]): ScopedTemplateInfo[] {
  return filenames.map((f) => ({ id: `${FILE_TEMPLATE_ID_PREFIX}${f}`, name: stripTemplateExt(f), builtin: false as const, path: f }));
}

/** The single template-registry-unavailable GuardError (R8: one message/code, shared by server.ts's
 *  requireTemplates and listTemplates below, not re-typed in two places). */
export function templateRegistryUnavailable(): GuardError {
  return new GuardError("テンプレレジストリが利用できません。create_template でテンプレートを生成するか、new_project に .pptx を渡してください。", "template-registry-unavailable");
}

export interface TemplateListResult {
  templates: (TemplateInfo | BuiltinTemplateInfo | ScopedTemplateInfo)[];
  note?: string;
  /** How many there are, when the list below was cut or filtered. */
  total?: number;
}

/** A list longer than this is cut (ADR-0051: the answer must not grow with the number of templates); `query` reaches the rest. */
export const TEMPLATE_LIST_MAX = 30;

const fold = (s: string): string => s.normalize("NFKC").toLowerCase();

/** The templates whose name contains `query` (all without one), at most TEMPLATE_LIST_MAX; what is left out is said. */
function shortList(r: TemplateListResult, query?: string): TemplateListResult {
  const q = fold(query?.trim() ?? "");
  const hits = q ? r.templates.filter((t) => fold(t.name).includes(q)) : r.templates;
  const templates = hits.slice(0, TEMPLATE_LIST_MAX);
  if (templates.length === r.templates.length) return r;
  const cut = hits.length > templates.length ? `該当 ${hits.length} 件のうち ${templates.length} 件です。query（名前の一部）で絞ってください。` : undefined;
  const none = hits.length === 0 ? "名前に合うテンプレートがありません。query を短くするか、省いてください。" : undefined;
  const note = cut ?? none;
  return { templates, total: r.templates.length, ...(note ? { note } : {}) };
}

/** Resolve `list_templates`: the GUI registry when one is pushed (register_templates); else, in solo
 *  mode, the built-in presets PLUS any `<root>/templates/*.{pptx,potx}` when `--root` is set; else
 *  (no registry, not solo) never-silent template-registry-unavailable. `note` guides a solo client
 *  that would otherwise see only built-ins toward surfacing its own templates (proposal #2). */
export function listTemplates(registry: TemplateStore | undefined, solo: boolean, scopeRoot: string | null, query?: string): TemplateListResult {
  if (registry) return shortList({ templates: registry.list() }, query);
  if (!solo) throw templateRegistryUnavailable();
  const scoped = scopeRoot ? scopedTemplateInfos(listScopedTemplates(scopeRoot)) : [];
  const templates = [...BUILTIN_TEMPLATES, ...scoped];
  return shortList(scoped.length ? { templates } : { templates, note: soloTemplateNote(scopeRoot) }, query);
}

/** Proposal #2: when a solo client would see only built-ins, tell it HOW to surface its own
 *  templates (the discovery is real but silent otherwise). Without --root, lead with the GUI route
 *  (#687): a fixed-args client such as the .mcpb cannot pass --root. The GUI is looked for again on every tool call
 *  (ADR-0040 D2, #728), so the AI app is NOT restarted (#1319); only a deck open in solo keeps the server solo until it is
 *  closed (front-decide.ts). The first connection is allowed once in a GUI dialog (ADR-0040 D3). */
function soloTemplateNote(scopeRoot: string | null): string {
  return scopeRoot
    ? `カスタムテンプレートは --root 配下の \`${SCOPED_TEMPLATES_SUBDIR}/\` に .pptx/.potx を置くと list_templates に現れます。`
    : "Alledito を起動してから list_templates をもう一度呼ぶと、利用者が取り込んだテンプレートも一覧に出ます。初めてつなぐときは、Alledito に出る確認で利用者に［許可］を押してもらってください。" +
      "ここで資料を開いているときは、先に save_project で保存し、close_document で閉じてください。今の一覧は内蔵テンプレートだけです。" +
      `--root を付けて起動できるクライアント（Claude Code・Cursor など）では、--root <dir> 起動＋その配下の \`${SCOPED_TEMPLATES_SUBDIR}/\` に .pptx/.potx を置くと一覧に現れます（または new_project(templatePath) で直接指定）。`;
}

/** use_template's id → bytes + a display name: one made by create_template, else the GUI's registry, else (solo) a preset
 *  or a file under --root. */
export async function resolveTemplate(id: string, registry: TemplateStore | undefined, solo: boolean, scopeRoot: string | null): Promise<{ bytes: Uint8Array; name?: string }> {
  if (id.startsWith(MADE_TEMPLATE_ID_PREFIX)) return resolveMadeTemplate(id);
  if (registry) {
    const bytes = registry.getBytes(id);
    if (!bytes) throw new GuardError(`テンプレが見つかりません: ${id}（list_templates で id を確認）`, "unknown-template");
    return { bytes, name: registry.list().find((t) => t.id === id)?.name };
  }
  if (!solo) throw templateRegistryUnavailable();
  return resolveSoloTemplate(id, scopeRoot);
}

/** Resolve a solo (GUI-less) use_template id to template bytes + a display name. A `file:` id names a
 *  discovered template under `<root>/templates/` (needs `--root`); anything else must be a built-in
 *  preset minted through the create_template harness (R8: one generation path). Never-silent: an
 *  unknown/absent id throws a GuardError the tool surfaces as { ok:false, code }. */
export async function resolveSoloTemplate(id: string, scopeRoot: string | null): Promise<{ bytes: Uint8Array; name: string }> {
  if (id.startsWith(FILE_TEMPLATE_ID_PREFIX)) {
    if (!scopeRoot) throw new GuardError(`file: テンプレートは --root（scope）起動時のみ使用できます: ${id}`, "scope-not-configured");
    const filename = id.slice(FILE_TEMPLATE_ID_PREFIX.length);
    return { bytes: readScopedTemplate(scopeRoot, filename), name: stripTemplateExt(filename) }; // scope-violation / scope-file-not-found (never-silent)
  }
  const builtin = BUILTIN_TEMPLATES.find((t) => t.id === id);
  const bytes = builtin && (await createBuiltinTemplate(builtin.id));
  if (!bytes) throw new GuardError(`テンプレが見つかりません: ${id}（list_templates で id を確認）`, "unknown-template");
  return { bytes, name: builtin!.name };
}
