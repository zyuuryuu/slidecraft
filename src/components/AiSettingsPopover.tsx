import { useState } from "react";
import { useTranslation } from "react-i18next";
import { PROVIDERS } from "../ipc/ai";
import { runningInTauri } from "../ipc/commands";
import type { AiGeneration } from "./useAiGeneration";
import { MAX_BEST_OF_N, toneClass } from "./ai-generation-types";
import LocalOnlyToggle from "./LocalOnlyToggle";

const field = "px-2 py-1 bg-field border border-edge rounded text-xs text-fg";

/**
 * AiSettingsPopover — the AI configuration (provider / model / endpoint / key / 上級), pulled out
 * of AiPanel's inline fold into a popover so the assist panel stays focused on GENERATING, not
 * configuring (a dev switches providers often; a user sets it once — [[ux_direction]]). The hook
 * logic (useAiGeneration) is unchanged: this is a pure re-home of the same controls.
 * #615: this is the ONLY place that edits the connection — the 「AIで生成」 dialog (LlmAssist) renders
 * this same component instead of its own copy (tests/ux-details-615.test.tsx).
 * #653: `surface="dialog"` is that inline use — the dialog's toggle already shows the title and the
 * connection status, and the candidate count (Best-of-N) only affects single-slide edits in the AI
 * dock, never whole-deck generation, so those are left out there (one settings source, fewer rows).
 * #823: only the rows a provider needs stay in view (provider → model → key). The expert rows — candidate count
 * (Best-of-N), a hand-typed Base URL, the local-only switch — sit in the ONE 「詳細」 fold (LocalOnlyToggle). The Base URL
 * stays in view only for Custom, which has no default and cannot work without it. No new setting (ADR-0042 D1).
 */
export default function AiSettingsPopover({ ai, surface = "dock" }: { ai: AiGeneration; surface?: "dock" | "dialog" }) {
  const { t } = useTranslation();
  const [showKey, setShowKey] = useState(false);
  const inDock = surface === "dock";
  // A hand-typed endpoint: not for native providers nor the runtime-managed builtin. In view only for Custom (no default).
  const hasBaseUrl = !ai.preset.native && ai.provider !== "builtin";
  const baseUrlInView = hasBaseUrl && ai.provider === "custom";
  const baseUrlInput = (
    <input
      className={`${field} w-56`}
      placeholder={t("aiSettings.baseUrlPlaceholder")}
      value={ai.cfg.baseURL}
      onChange={(e) => ai.setField("baseURL", e.target.value)}
    />
  );
  return (
    <div className="flex flex-col gap-2.5 p-3">
      {inDock && <div className="text-[11px] font-medium text-fg2">{t("aiSettings.title")}</div>}

      {inDock && (
        <div className="flex items-center gap-2 text-[11px] flex-wrap">
          <span className={toneClass(ai.connection.tone)}>●</span>
          <span className="text-fg2">{ai.connection.label}</span>
          {ai.connection.hint && <span className="text-faint">— {ai.connection.hint}</span>}
        </div>
      )}

      <div className="flex items-center gap-2 text-[11px] flex-wrap">
        <span className="shrink-0 text-muted">{t("aiSettings.provider")}</span>
        <select
          value={ai.provider}
          onChange={(e) => ai.setProvider(e.target.value as typeof ai.provider)}
          className={field}
        >
          {PROVIDERS.filter((p) => !ai.localModelOnly || p.local || p.id === "custom").map((p) => (
            <option key={p.id} value={p.id}>{p.label}</option>
          ))}
        </select>
        {ai.ollamaModels && ai.ollamaModels.length > 0 && ai.provider !== "ollama" && (
          <button
            onClick={ai.switchToOllama}
            className="px-2 py-0.5 rounded bg-field text-accent-soft hover:bg-edge border border-edge"
            title={t("aiSettings.switchToOllamaTitle")}
          >
            {t("aiSettings.switchToOllama")}
          </button>
        )}
        {runningInTauri() &&
          (ai.builtinStatus.kind === "idle" || ai.builtinStatus.kind === "error") &&
          // Show the start/enable button when another provider is active OR builtin is selected but NOT
          // connected (未取得・未起動・応答しない). Previously it was hidden once builtin was selected with
          // weights present, leaving no recovery when a stale endpoint blocked auto-start.
          (ai.provider !== "builtin" || ai.weightsPresent === false || !ai.connection.ok) && (
            <button
              onClick={ai.switchToBuiltin}
              className="px-2 py-0.5 rounded bg-field text-accent-soft hover:bg-edge border border-edge"
              title={t("aiSettings.startBuiltinTitle")}
            >
              {ai.weightsPresent === false
                ? t("aiSettings.downloadBuiltin", {
                    model: ai.builtinModel?.display ?? t("aiSettings.offlineAiName"),
                    gb: ai.builtinModel ? (ai.builtinModel.sizeMb / 1024).toFixed(1) : "?",
                  })
                : ai.provider === "builtin"
                  ? t("aiSettings.startBuiltin")
                  : t("aiSettings.useBuiltin")}
            </button>
          )}
        {runningInTauri() && ai.builtinStatus.kind === "running" && (
          <button
            onClick={ai.stopBuiltin}
            className="px-2 py-0.5 rounded bg-field text-fg2 hover:bg-edge border border-edge"
            title={t("aiSettings.stopBuiltinTitle")}
          >
            {t("aiSettings.stopBuiltin")}
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {baseUrlInView && baseUrlInput}
        {ai.provider === "builtin" && ai.builtinStatus.kind !== "running" ? (
          // The builtin model is capability-selected + auto-adopted, not user-typed — show it
          // read-only (the real tier model, not a stale saved name) until it's actually running.
          <span className={`${field} w-44 text-muted flex items-center`}>
            {ai.builtinModel?.display ?? t("aiSettings.builtinModel")}
          </span>
        ) : ai.models.length > 0 ? (
          <select
            className={`${field} w-44`}
            value={ai.cfg.model}
            onChange={(e) => ai.setField("model", e.target.value)}
          >
            {ai.cfg.model && !ai.models.includes(ai.cfg.model) && (
              <option value={ai.cfg.model}>{t("aiSettings.modelNotInstalled", { model: ai.cfg.model })}</option>
            )}
            {ai.models.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
        ) : (
          <input
            className={`${field} w-40`}
            placeholder={t("aiSettings.modelPlaceholder")}
            value={ai.cfg.model}
            onChange={(e) => ai.setField("model", e.target.value)}
          />
        )}
        <button
          onClick={ai.refreshModels}
          type="button"
          title={t("aiSettings.refreshModels")}
          className={`${field} hover:bg-edge`}
        >
          ↻
        </button>
        {/* API key / remember are unused for the runtime-managed builtin model — hide them. */}
        {ai.provider !== "builtin" && (
          <>
            <input
              className={`${field} w-56`}
              type={showKey ? "text" : "password"}
              placeholder={ai.preset.keyRequired ? t("aiSettings.apiKey") : t("aiSettings.apiKeyOptional")}
              value={ai.cfg.apiKey}
              onChange={(e) => ai.setField("apiKey", e.target.value)}
              autoComplete="off"
            />
            <button type="button" data-testid="ai-key-visibility" onClick={() => setShowKey((v) => !v)} className={`${field} hover:bg-edge`}>{showKey ? t("aiSettings.hideKey") : t("aiSettings.showKey")}</button>
            <label className="min-h-6 flex items-center gap-1 text-xs text-muted">
              <input
                type="checkbox"
                checked={ai.rememberKey}
                onChange={(e) => ai.setRememberKey(e.target.checked)}
              />
              {t("aiSettings.rememberKey")}
            </label>
          </>
        )}
      </div>
      {!ai.preset.native && ai.provider !== "builtin" && ai.models.length === 0 && (
        <span className="text-[11px] text-faint">
          {ai.modelsError ? t("aiSettings.modelsFetchError", { error: ai.modelsError }) : t(ai.provider === "ollama" ? "aiSettings.modelsEmpty.ollama" : "aiSettings.modelsEmpty.remote")}
        </span>
      )}

      {/* The model-list error says 「Base URL を確認」 — so a folded Base URL is shown then. */}
      <LocalOnlyToggle ai={ai} open={hasBaseUrl && !baseUrlInView && !!ai.modelsError}>
        {/* Best-of-N: generate N candidates for a single-slide edit and let the adoption gate pick the
            best. Capped at MAX_BEST_OF_N so a mistaken huge value can't spawn a runaway fan-out. */}
        {inDock && <label className="flex items-center gap-2 text-xs text-muted" title={t("aiSettings.bestOfNTitle")}>
          <span className="text-fg2">{t("aiSettings.bestOfNLabel")}</span>
          <input
            type="number"
            min={1}
            max={MAX_BEST_OF_N}
            value={ai.bestOfN}
            onChange={(e) => ai.setBestOfN(Number(e.target.value))}
            className={`${field} w-14`}
          />
          <span className="text-faint">{t("aiSettings.bestOfNRange", { max: MAX_BEST_OF_N })}</span>
        </label>}
        {hasBaseUrl && !baseUrlInView && baseUrlInput}
      </LocalOnlyToggle>
    </div>
  );
}
