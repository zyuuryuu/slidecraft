/**
 * LayoutSection.tsx — the slide form's layout picker (Auto / a pinned layout / ranked candidates).
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLayoutLabel } from "../layout-label";
import type { SectionProps } from "./section";

interface LayoutSectionProps extends SectionProps {
  /** The LOADED template's actual layout names (none loaded → just Auto). */
  layoutNames?: string[];
  /** The layout `Auto` actually resolved to (so the UI can show "Auto → X"). */
  resolvedLayout?: string;
  /** Ranked layout candidates (auto pick first) — shown as one-click "also try" chips. */
  suggestions?: string[];
}

export default function LayoutSection({ slide, layoutNames, resolvedLayout, suggestions, onChange }: LayoutSectionProps) {
  const { t } = useTranslation();
  const labelOf = useLayoutLabel();
  // Layout is meta/structural (which master layout), changed rarely — collapse it by default so the
  // content fields lead; the header still shows the active layout, expand to change it.
  const [layoutOpen, setLayoutOpen] = useState(false);
  const updateLayout = (layout: string) => onChange({ ...slide, layout });
  // What the collapsed Layout header shows: the ACTIVE layout (Auto resolves to a concrete name).
  const autoLabel = resolvedLayout ? t("slideEditor.autoResolvedTo", { layout: labelOf(resolvedLayout) }) : t("slideEditor.auto");
  const layoutLabel = slide.layout === "auto" ? autoLabel : labelOf(slide.layout);

  return (
    <div data-notation="layoutPin" data-form="edit">
      <button
        type="button"
        onClick={() => setLayoutOpen((o) => !o)}
        aria-expanded={layoutOpen}
        className="w-full flex items-center justify-between gap-2 py-0.5 text-left group"
      >
        <span className="text-[11px] text-faint uppercase tracking-wider">{t("slideEditor.layout")}</span>
        <span className="flex items-center gap-1 min-w-0 text-[11px] text-muted group-hover:text-fg2">
          <span className="truncate" title={slide.layout === "auto" ? resolvedLayout : slide.layout}>{layoutLabel}</span>
          <span className="shrink-0 text-dim">{layoutOpen ? "▾" : "▸"}</span>
        </span>
      </button>

      {layoutOpen && (
        <div className="mt-1">
          <select
            value={slide.layout}
            onChange={(e) => updateLayout(e.target.value)}
            className="w-full px-2 py-1.5 bg-field border border-edge rounded text-sm text-fg"
          >
            <option value="auto">{autoLabel}</option>
            {/* Only the LOADED template's layouts — with no template there is nothing to pin, so just Auto (#117). */}
            {(layoutNames ?? []).map((name) => (
              <option key={name} value={name} title={name}>{labelOf(name)}</option>
            ))}
          </select>

          {/* Ranked candidates (★ = Auto's top pick = best score; the rest are the next-best) + an Auto
              toggle. Picking a candidate PINS it; ⟳Auto re-adapts (keeps slide.layout === "auto"). */}
          {suggestions && suggestions.length > 1 && (
            <div className="mt-1.5 flex flex-wrap gap-1 items-center">
              <span className="text-[11px] text-faint">{t("slideEditor.candidates")}</span>
              {suggestions.map((name, i) => {
                const active = slide.layout === name;
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => updateLayout(name)}
                    title={`${i === 0 ? t("slideEditor.topCandidateTitle") : t("slideEditor.nextCandidateTitle")}\n${name}`}
                    className={`px-1.5 py-0.5 rounded text-[11px] border ${
                      active ? "bg-accent border-accent text-on-accent" : "bg-field border-edge text-fg2 hover:border-accent/60"
                    }`}
                  >
                    {i === 0 && "★ "}{labelOf(name)}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => updateLayout("auto")}
                title={t("slideEditor.resetToAutoTitle")}
                className={`px-1.5 py-0.5 rounded text-[11px] border ${
                  slide.layout === "auto" ? "bg-accent border-accent text-on-accent" : "bg-field border-edge text-fg2 hover:border-accent/60"
                }`}
              >
                {t("slideEditor.resetToAuto")}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
