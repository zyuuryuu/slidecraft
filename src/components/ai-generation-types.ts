/**
 * ai-generation-types.ts — the types, constants and PURE helpers behind useAiGeneration.
 *
 * Split out of useAiGeneration.ts (R1 400-line cap): everything here is framework-free (no hooks,
 * no React state) so it can be unit-tested and imported without pulling in the hook. The hook wires
 * these into state/effects; the response shaping (postProcessAiResult) and failure classification
 * (classifyAiFailure) live here as plain functions.
 */
import type { LayoutCatalog } from "../engine/template-catalog";
import { extractDeckPlan, deckPlanToDeck, stripMarkdownFence, type ParseResult } from "../engine/deck-plan";
import { sanitizeSlideEditOutput } from "../engine/edit-sanitize";
import { serializeMd } from "../engine/md-serializer";
import { DiagramSpecSchema } from "../engine/schema";
import { diagramSpecToYaml } from "../engine/mermaid-to-diagram";
import { parseJsonLoose } from "../engine/json-salvage";
import { parseTemplateSpecResponse } from "../engine/template-spec-prompts";
import { PROVIDERS, type ProviderId } from "../ipc/ai";
import type { DiagramType } from "../engine/llm-prompts";
import { AI_CONFIG_STORAGE } from "../ipc/key-store";
import i18n from "../i18n";
import { textFieldsAsStrings } from "../engine/diagram-yaml";

/** Diagram-mode type choice: a concrete shape, or "auto" → Stage-1 routing picks it. */
export type DiagramTypeChoice = DiagramType | "auto";

/** Local-model-only toggle persists to its OWN key, UNCONDITIONALLY (a security setting
 *  must not depend on the "remember API key" opt-in that gates AI_CONFIG_STORAGE). */
export const LOCAL_ONLY_STORAGE = "slidecraft_local_only";

/** Best-of-N candidate count (single-slide edit). Persists to its own key. N=1 disables best-of-N.
 *  HARD-clamped to [1, MAX_BEST_OF_N] so a mistaken huge value (e.g. 100) can never spawn a runaway
 *  fan-out (100 offline generations would exhaust memory/time). */
export const BEST_OF_N_STORAGE = "slidecraft_best_of_n";
export const MAX_BEST_OF_N = 5;
export const clampBestOfN = (n: number): number => Math.max(1, Math.min(MAX_BEST_OF_N, Math.floor(Number(n) || 1)));

export interface AiProviderConfig {
  baseURL: string;
  model: string;
  apiKey: string;
}
export type AiConfigMap = Record<ProviderId, AiProviderConfig>;
/** The capability-selected default offline model (from Rust model_tier::builtin_model_info). */
export interface BuiltinModelInfo { tier: "small" | "balanced"; display: string; file: string; sizeMb: number; }
export type AiMode = "slides" | "slide" | "condense" | "diagram" | "diagram-edit" | "template-spec";

export type AiTaskStatus = "running" | "done" | "error" | "cancelled";
/** One AI request as a tracked task — the unit of the central task store. Every
 *  surface (AiPanel, LlmAssist, the refine loop) submits these, so progress, history
 *  and cancellation are uniform and a manual request can't silently collide with the
 *  loop's per-slide calls. */
export interface AiTask {
  id: string;
  docId: string; // the document this task belongs to (multi-document scoping)
  mode: AiMode;
  label: string; // human scope, e.g. "スライド3を整形" / "デッキ生成"
  prompt: string;
  status: AiTaskStatus;
  result: string; // streamed live, then post-processed on done
  error?: string;
  notice?: string; // non-blocking 告知 (e.g. deterministic-repair dropped a corrupt unit)
  diagramType?: DiagramTypeChoice; // diagram mode: chosen shape ("auto" → resolved by the route call)
  startedAt: number;
  finishedAt?: number;
}

export const MAX_TASKS = 50; // keep the most recent N in history

/** The user-visible label for an AI mode (shown in the task list). i18n-resolved at call
 *  time — a function (not a const map) so it reflects the current language, not the one
 *  loaded at module-eval. Keys mirror the AiMode union under the `aiMode` namespace. */
export function modeLabel(mode: AiMode): string {
  return i18n.t(`aiMode.${mode}`);
}

/** Classify a failed AI call so the refine loop can decide whether to retry: a cancel
 *  never retries; config/auth errors won't fix themselves; transient failures (network,
 *  timeout, rate-limit, 5xx, empty/garbled response) are worth another try or two. */
export function classifyAiFailure(e: unknown, signal?: AbortSignal): { cancelled: boolean; retryable: boolean; message: string } {
  const message = e instanceof Error ? e.message : String(e);
  if (message === "cancelled" || signal?.aborted) return { cancelled: true, retryable: false, message };
  const m = message.toLowerCase();
  const permanent = /\b(401|403|404)\b|unauthorized|invalid api key|\bapi key\b|model not found|no such model/.test(m);
  return { cancelled: false, retryable: !permanent, message };
}

export function defaultConfigs(): AiConfigMap {
  const out = {} as AiConfigMap;
  for (const p of PROVIDERS) {
    out[p.id] = { baseURL: p.baseURL, model: p.model, apiKey: "" };
  }
  return out;
}

/** Blank the builtin runtime's baseURL. It's an EPHEMERAL per-run port (llamafile picks it on spawn),
 *  so it must NEVER persist/restore: a stale endpoint from a past session defeats auto-start-on-generate
 *  (which only fires when baseURL is empty) and shows "接続できません" against a dead port. Applied to any
 *  config coming from / going to storage; a fresh install's builtin baseURL is already "", so it's a no-op. */
export function freshBuiltin(cfgs: AiConfigMap): AiConfigMap {
  return cfgs.builtin ? { ...cfgs, builtin: { ...cfgs.builtin, baseURL: "" } } : cfgs;
}

/** Read persisted AI config ONCE — used as a lazy useState initializer (NOT a mount effect), so
 *  there is no synchronous setState / cascading render on mount. Seeds the state + hadSavedConfig. */
export function loadSavedConfig(): { localOnly: boolean; bestOfN: number; provider?: ProviderId; configs?: Partial<AiConfigMap>; hadSaved: boolean } {
  try {
    const localOnly = localStorage.getItem(LOCAL_ONLY_STORAGE) === "1";
    const bestOfN = clampBestOfN(Number(localStorage.getItem(BEST_OF_N_STORAGE) ?? 1));
    const raw = localStorage.getItem(AI_CONFIG_STORAGE);
    if (!raw) return { localOnly, bestOfN, hadSaved: false };
    const saved = JSON.parse(raw) as { provider?: ProviderId; configs?: Partial<AiConfigMap> };
    return { localOnly, bestOfN, provider: saved.provider, configs: saved.configs, hadSaved: true };
  } catch {
    return { localOnly: false, bestOfN: 1, hadSaved: false };
  }
}

/** A parsed DeckPlan → the "slides" surface result (engine Markdown + joined notices). Shared by the
 *  plain path below and the regenerate-violations path (deck-retry.ts, #107) so both shape identically. */
export function shapeDeckResult(parsed: ParseResult, catalog?: LayoutCatalog): { result?: string; error?: string; notice?: string } {
  // Pass the catalog so a kind the master can't express (table/columns/diagram) is degraded to
  // content bullets deterministically, instead of emitting an unrenderable slide (#11).
  if (!parsed.ok) return { error: `Couldn't read the generated plan: ${parsed.error}` };
  const notice = parsed.notices?.length ? parsed.notices.join(" / ") : undefined;
  return { result: serializeMd(deckPlanToDeck(parsed.plan, catalog)), ...(notice ? { notice } : {}) };
}

/** Mode-specific post-processing: the model's raw text → the form each surface uses
 *  (slides → engine Markdown, slide → fenced Markdown, diagram-edit → validated YAML). Returns
 *  either a result or a human error — centralised so every task path (foreground + loop) treats
 *  responses identically. Pure (no state); the hook wraps it in a useCallback bound to `catalog`. */
export function postProcessAiResult(mode: AiMode, raw: string, catalog?: LayoutCatalog): { result?: string; error?: string; notice?: string } {
  if (mode === "slides") return shapeDeckResult(extractDeckPlan(raw), catalog);
  if (mode === "slide" || mode === "condense") {
    // Strip the meta-chatter a weak offline model leaks (format label / echoed Instruction / prose
    // note) BEFORE the diff/reconcile sees it — harness over model (ADR-0016 の相談メモ・edit-sanitize).
    const md = sanitizeSlideEditOutput(stripMarkdownFence(raw));
    return md
      ? { result: md }
      : { error: i18n.t("aiStatus.noValidEdit") };
  }
  if (mode === "diagram-edit") {
    const r = parseJsonLoose(raw);
    if (!r.ok) return { error: "Couldn't find a diagram in the response." };
    const parsed = DiagramSpecSchema.safeParse(textFieldsAsStrings(r.value));
    return parsed.success ? { result: diagramSpecToYaml(parsed.data) } : { error: `Invalid diagram: ${parsed.error.issues[0]?.message}` };
  }
  if (mode === "template-spec") {
    // AI は提案のみ — 検証・フォールバック・コントラスト修正は決定論（ADR-0005）。result は
    // 正規化済み TemplateSpec の JSON（TemplateCreator が parse してフォームに反映する）。
    const r = parseTemplateSpecResponse(raw);
    if (!r.ok) return { error: r.error };
    return { result: JSON.stringify(r.spec), ...(r.notices.length ? { notice: r.notices.join(" / ") } : {}) };
  }
  return { result: raw }; // "diagram" → raw passthrough
}

/** The AI connection as the UI shows it. `ok` = usable right now. `needsUserAction` = only the user can fix
 *  it (enter a key, pick a model, download, restart…) — as opposed to "wait" (checking / downloading / starting)
 *  or "it will fix itself" (the builtin runtime auto-starts on generate). The 「AIで生成」 dialog opens its
 *  settings on this signal (#669); computeConnection is the ONLY place that decides it (R8). */
export interface ConnectionStatus { ok: boolean; needsUserAction: boolean; tone: "ok" | "warn" | "err" | "checking"; label: string; hint?: string; }

/** The status dot's colour for a connection tone — the ONE mapping shared by the AI dock pill, the
 *  settings popover and the 「AIで生成」 dialog (R8, #653). */
export function toneClass(tone: ConnectionStatus["tone"]): string {
  return tone === "ok" ? "text-green-400" : tone === "err" ? "text-red-400" : tone === "checking" ? "text-muted" : "text-amber-400";
}

/** What a failed model-list check says about the key: a definite answer (401 / 403) or "couldn't tell"
 *  (unreachable, 5xx, 429…). The ONE reading of the error text, shared by the connection label below and
 *  by useProviderModels' cache (only definite answers are cached, #712) — R8. */
export function verificationFailure(error: string): "key-invalid" | "key-forbidden" | "inconclusive" {
  const status = /\bHTTP (\d{3})\b/.exec(error)?.[1];
  return status === "401" ? "key-invalid" : status === "403" ? "key-forbidden" : "inconclusive";
}

/** The shared tail of every list-verified branch: checking → error → (the branch's own list verdict). */
const CHECKING = (): ConnectionStatus => ({ ok: false, needsUserAction: false, tone: "checking", label: i18n.t("aiStatus.checkingConnection") });
const cantConnect = (error: string): ConnectionStatus => ({ ok: false, needsUserAction: true, tone: "err", label: i18n.t("aiStatus.cantConnect"), hint: i18n.t("aiStatus.checkEndpointHint", { error }) });
const notInList = (labelKey: "aiStatus.checkModelNameHint" | "aiStatus.selectModel", count: number): ConnectionStatus => ({ ok: false, needsUserAction: true, tone: "warn", label: i18n.t(labelKey), hint: count ? i18n.t("aiStatus.modelsAvailableHint", { count }) : undefined });
function byModelList(
  a: { modelsLoading: boolean; modelsError: string | null },
  onError: (error: string) => ConnectionStatus,
  onList: () => ConnectionStatus,
): ConnectionStatus {
  if (a.modelsLoading) return CHECKING();
  return a.modelsError ? onError(a.modelsError) : onList();
}

/** Derive a human-readable connection status for the CURRENT provider + an actionable hint when it
 *  isn't ready. Pure function of the resolved config/runtime state, so the hook just feeds it values.
 *  `modelsSkipped: "local"` = the check was deliberately not made (local-model-only, no cloud egress) —
 *  an explicit state, not an error (#712). */
export function computeConnection(a: {
  provider: ProviderId;
  preset: { native: boolean; keyRequired: boolean };
  cfg: AiProviderConfig;
  builtinStatus: { kind: string; message?: string; pct?: number };
  weightsPresent: boolean | null;
  builtinModel: BuiltinModelInfo | null;
  modelsLoading: boolean;
  modelsError: string | null;
  models: string[];
  modelsSkipped?: "local" | null;
}): ConnectionStatus {
  const { provider, preset, cfg, builtinStatus, weightsPresent, builtinModel, modelsError, models } = a;
  const isOllama = provider === "ollama";
  if (preset.native) {
    // A check in flight (e.g. right after local-only was switched OFF) wins over a stale skipped mark.
    if (a.modelsLoading) return CHECKING();
    // Local-model-only: the cloud is deliberately not asked. Say so — not "can't connect" (#712).
    if (a.modelsSkipped === "local") return { ok: false, needsUserAction: true, tone: "warn", label: i18n.t("aiStatus.localOnlyNoCheck") };
    if (preset.keyRequired && !cfg.apiKey.trim()) return { ok: false, needsUserAction: true, tone: "warn", label: i18n.t("aiStatus.apiKeyMissing"), hint: i18n.t("aiStatus.apiKeyMissingHint", { settings: i18n.t("aiSettings.title") }) };
    if (!cfg.model.trim()) return { ok: false, needsUserAction: true, tone: "warn", label: i18n.t("aiStatus.modelNotSelected") };
    // Green only on a VERIFIED key: the Models API list fetched with it (#691 — never on the fixed list).
    return byModelList(a, (error) => {
      const why = verificationFailure(error);
      if (why === "key-invalid") return { ok: false, needsUserAction: true, tone: "err", label: i18n.t("aiStatus.apiKeyInvalid"), hint: i18n.t("aiStatus.apiKeyInvalidHint") };
      if (why === "key-forbidden") return { ok: false, needsUserAction: true, tone: "err", label: i18n.t("aiStatus.apiKeyForbidden"), hint: i18n.t("aiStatus.apiKeyForbiddenHint") };
      return cantConnect(error);
    }, () => models.includes(cfg.model)
      ? { ok: true, needsUserAction: false, tone: "ok", label: i18n.t("aiStatus.usingModel", { model: cfg.model }) }
      : notInList("aiStatus.checkModelNameHint", models.length));
  }
  if (provider === "builtin") {
    if (builtinStatus.kind === "downloading") return { ok: false, needsUserAction: false, tone: "checking", label: i18n.t("aiStatus.downloadingModel", { model: builtinModel?.display ?? i18n.t("aiStatus.modelFallback"), pct: builtinStatus.pct ?? 0 }) };
    if (builtinStatus.kind === "starting") return { ok: false, needsUserAction: false, tone: "checking", label: i18n.t("aiStatus.offlineStarting") };
    if (builtinStatus.kind === "error") return { ok: false, needsUserAction: true, tone: "err", label: i18n.t("aiStatus.offlineStartFailed"), hint: builtinStatus.message };
    if (!cfg.baseURL.trim()) {
      // Not started yet is NOT something the user must fix: generate auto-starts the runtime (#669).
      return weightsPresent === false
        ? { ok: false, needsUserAction: true, tone: "warn", label: i18n.t("aiStatus.modelNotFetched", { model: builtinModel?.display ?? i18n.t("aiStatus.offlineAiFallback") }), hint: i18n.t("aiStatus.downloadFirstHint", { gb: builtinModel ? (builtinModel.sizeMb / 1024).toFixed(1) : "?" }) }
        : { ok: false, needsUserAction: false, tone: "warn", label: i18n.t("aiStatus.offlineNotStarted"), hint: i18n.t("aiStatus.offlineAutoStartHint") };
    }
    // baseURL is set but the runtime isn't answering (a stale port from a past session, or it stopped).
    // Give the ACTIONABLE fix instead of the generic "接続できません".
    if (modelsError) return { ok: false, needsUserAction: true, tone: "err", label: i18n.t("aiStatus.offlineNotResponding"), hint: i18n.t("aiStatus.offlineRestartHint") };
    // baseURL filled + reachable → fall through to the generic model checks below.
  }
  if (!cfg.baseURL.trim()) return { ok: false, needsUserAction: true, tone: "warn", label: i18n.t("aiStatus.baseUrlMissing") };
  return byModelList(a, (error) => isOllama
    ? { ok: false, needsUserAction: true, tone: "err", label: i18n.t("aiStatus.ollamaCantConnect"), hint: i18n.t("aiStatus.ollamaServeHint") }
    : cantConnect(error), () => {
    if (models.length === 0) {
      return { ok: false, needsUserAction: true, tone: "warn", label: i18n.t("aiStatus.noModelsAvailable"), hint: isOllama ? i18n.t("aiStatus.ollamaPullHint") : i18n.t("aiStatus.checkModelNameHint") };
    }
    if (preset.keyRequired && !cfg.apiKey.trim()) return { ok: false, needsUserAction: true, tone: "warn", label: i18n.t("aiStatus.apiKeyMissing") };
    if (!cfg.model.trim() || !models.includes(cfg.model)) return notInList("aiStatus.selectModel", models.length);
    return { ok: true, needsUserAction: false, tone: "ok", label: i18n.t("aiStatus.connectedOk", { model: cfg.model, count: models.length }) };
  });
}
