import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { AiGeneration } from "./useAiGeneration";

/**
 * LocalOnlyToggle — the local-model-only egress control, shared by AiPanel + LlmAssist so it
 * reads identically on both AI surfaces. Tucked into a collapsed "上級設定" disclosure (it's a
 * niche privacy switch, not everyday UI) — but it AUTO-EXPANDS and shows a badge while active, so
 * an enabled block is never hidden. When on, the provider <select>s hide cloud providers and
 * generation is hard-blocked from any non-local target (enforced in useAiGeneration.canGenerate
 * AND ipc/ai.generateWithAI — this checkbox is just the UI).
 * #823: this disclosure is the settings' ONE 「詳細」 — the other expert rows (candidate count, a hand-typed Base URL)
 * come in as `children`, so there is a single fold, not two. `open` lets the caller show a folded row the user must
 * look at now (the Base URL when the model list could not be fetched).
 */
export default function LocalOnlyToggle({ ai, children, open = false }: { ai: AiGeneration; children?: ReactNode; open?: boolean }) {
  const { t } = useTranslation();
  return (
    <details open={ai.localModelOnly || open} className="text-[11px]">
      <summary className="cursor-pointer select-none text-faint hover:text-fg2 flex items-center gap-1.5">
        <span>⚙ {t("localOnly.advancedSettings")}</span>
        {ai.localBlocked && (
          <span className="px-1.5 py-0.5 rounded bg-danger text-danger-soft text-[10px]">
            {t("localOnly.cloudBlockedBadge")}
          </span>
        )}
      </summary>
      <label
        className="mt-1.5 flex items-center gap-1.5 text-fg2 cursor-pointer select-none"
        title={t("localOnly.toggleTitle")}
      >
        <input
          type="checkbox"
          checked={ai.localModelOnly}
          onChange={(e) => ai.setLocalModelOnly(e.target.checked)}
          className="accent-accent"
        />
        🔒 {t("localOnly.localModelOnly")}
      </label>
      {children && <div className="mt-2 flex flex-col gap-2">{children}</div>}
    </details>
  );
}
