import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Transition } from "../engine/html-shell";
import type { ChartsMode } from "../engine/pptx-native-chart";
import SettingsMenu from "./SettingsMenu";
import HtmlTransitionPicker from "./HtmlTransitionPicker";
import MenuChoiceRow from "./MenuChoiceRow";
import BarTip from "./BarTip";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { BarMenuContent, BarMenuItem, BarMenuSection } from "./BarMenu";
import { BAR_HOVER } from "./bar-button";
import { templateGateReason, type TemplateGate } from "./template-gate";

interface ToolbarProps {
  onSave: () => void;
  onGenerate: (charts?: ChartsMode) => void;
  /** Whether the deck has a chart PowerPoint can hold as its own (asked when the menu opens): shows the chart choice. */
  hasCharts?: () => boolean;
  /** Export a self-contained standalone HTML presentation (.html) with the chosen transition. */
  onExportHtml?: (transition?: Transition) => void;
  /** Export a PDF (one slide per page). */
  onExportPdf?: () => void;
  /** Export every slide as a PNG, in one ZIP (desktop app only). */
  onExportPng?: () => void;
  /** Save / open the editable PROJECT (.scft = deck + template). */
  onSaveProject?: () => void;
  /** Save under another name. Given only when saving goes back to a file without asking. */
  onSaveProjectAs?: () => void;
  onOpenProject?: () => void;
  onAiAssist?: () => void;
  /** Number of AI tasks currently running → a live badge on the AI button. */
  aiRunning?: number;
  /** A 協働 (live-collab) session is active → an emerald pulse on the AI button. */
  aiCollabActive?: boolean;
  generating: boolean;
  hasSpec: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  /** Help → docs site (issue #114). Lives in the ⚙ menu (#614). */
  onHelp?: () => void;
  /** 📝 原稿 (Draft) → the draft modal. Omit → no draft button. */
  onDraft?: () => void;
  /** Draft gate: `"busy"` = a template adjust is open (disabled); `"newTab"` = this deck is shared with the AI, so the
   *  draft opens in a NEW tab (#774 — enabled, the tooltip says so). */
  draftGate?: "newTab" | "busy";
  /** #843: the 🎨 template entry of the File menu — the current name and what opens the template dialog. `gate` = why it
   *  cannot be changed now. */
  template?: { name: string; onOpen: () => void; gate?: TemplateGate };
}

export default function Toolbar({
  onSave,
  onGenerate,
  hasCharts,
  onExportHtml,
  onExportPdf,
  onExportPng,
  onSaveProject,
  onSaveProjectAs,
  onOpenProject,
  onAiAssist,
  aiRunning = 0,
  aiCollabActive = false,
  generating,
  hasSpec,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onHelp,
  onDraft,
  draftGate,
  template,
}: ToolbarProps) {
  const { t } = useTranslation();
  const [exportOpen, setExportOpen] = useState(false);
  const [htmlTransition, setHtmlTransition] = useState<Transition>("slide"); // #650: chosen in the File menu itself
  const [charts, setCharts] = useState<ChartsMode>("shapes"); // #1062: likewise
  // #724: the bar's 6 buttons are shadcn/ui Buttons (Base UI); their descriptions are Tooltips (was `title=`, see BarTip).
  // The TooltipProvider (delay BAR_TOOLTIP_DELAY) wraps the whole app in main.tsx (the draft dialog's 🎨 shares it).
  // secondary = bg-edge (the old look); the app's hover (accent/40) is kept. Height = the Button's 32px (as before).
  const sec = `px-3 font-normal ${BAR_HOVER}`;
  const icon = `font-normal ${BAR_HOVER} disabled:opacity-30`;

  return (
    <div data-testid="top-bar" className="flex min-w-0 flex-1 items-center gap-2 px-4 py-2">
      <div className="flex items-center gap-1 mr-4">
        <div className="w-1 h-6 bg-accent rounded-full" />
        {/* #741: below 760px the wordmark makes way (still the page's heading for screen readers): it is not an operation.
            #750: at the same width the AI button's co-editing words shorten to toolbar.aiLabel + ●; the full words stay in its
            name (aria-label) and its description (BarTip). */}
        <h1 className="text-fg font-semibold text-lg tracking-tight max-[760px]:sr-only">SlideCraft</h1>
      </div>

      {onUndo && (
        <div className="flex items-center gap-0.5">
          <BarTip label={t("toolbar.undo")}>
            <Button variant="secondary" size="icon" onClick={onUndo} disabled={!canUndo} aria-label={t("toolbar.undo")}
              className={icon}>
              ↶
            </Button>
          </BarTip>
          <BarTip label={t("toolbar.redo")}>
            <Button variant="secondary" size="icon" onClick={onRedo} disabled={!canRedo} aria-label={t("toolbar.redo")}
              className={icon}>
              ↷
            </Button>
          </BarTip>
        </div>
      )}

      {/* #614: the bar holds only the DOCUMENT's operations — ↶ ↷ ｜ 📁ファイル 📝原稿入力 ｜ ✨AI ⚙ (#692 wording, #821; 🎨テンプレート moved into 📁ファイル, #843).
          App settings (language / theme / help) live in the ⚙ menu at the right end. */}
      <div className="w-px h-6 bg-edge mx-1" aria-hidden />

      {/* File menu — project save/open (.scft = editable) + export (PPTX / Markdown). #724: shadcn DropdownMenu (Base UI) —
          an item closes the menu itself; the HTML transition row is not an item (arrow keys skip it, Tab reaches it). */}
      {/* #821: the label is 「📁 ファイル」 again; what the menu holds is in its description (BarTip), as #692 first proposed. */}
      <DropdownMenu open={exportOpen} onOpenChange={setExportOpen}>
        <BarTip label={t("toolbar.fileTitle")}>
        <DropdownMenuTrigger
          render={<Button className="px-4 hover:bg-accent-hi" />}
          aria-expanded={exportOpen}
        >
          {generating ? t("toolbar.exporting") : t("toolbar.file")}
          <span className="text-[10px] opacity-80">▾</span>
        </DropdownMenuTrigger>
        </BarTip>
        <BarMenuContent className="w-80">
          <FileMenuPanel
            onSave={onSave} onGenerate={onGenerate} hasCharts={hasCharts} charts={charts} onCharts={setCharts} onExportHtml={onExportHtml} onExportPdf={onExportPdf} onExportPng={onExportPng} onSaveProject={onSaveProject} onSaveProjectAs={onSaveProjectAs} onOpenProject={onOpenProject} template={template}
            generating={generating} hasSpec={hasSpec} htmlTransition={htmlTransition} onHtmlTransition={setHtmlTransition}
          />
        </BarMenuContent>
      </DropdownMenu>

      {/* 📝 原稿 (Draft) = secondary action. Gated while collab-locked or while a template adjust is open; the tooltip says why
          with the same words as the AI dock's guidance (#713: one key per reason). */}
      {onDraft && (
        <BarTip label={draftGate === "newTab" ? t("app.draftGateNewTab") : draftGate === "busy" ? t("app.draftGateBusy") : t("app.draftButtonTitle")}>
          <Button variant="secondary" onClick={onDraft} disabled={draftGate === "busy"} className={`${sec} disabled:opacity-40`}>
            {t("toolbar.draft")}
          </Button>
        </BarTip>
      )}

      <div className="flex-1" />

      {onAiAssist && (
        <BarTip
          label={
            aiCollabActive ? t("toolbar.aiCollabTitle")
              : aiRunning > 0 ? t("toolbar.aiRunningTitle", { n: aiRunning })
                : t("toolbar.aiTitle")
          }
        >
        <Button
          onClick={onAiAssist}
          data-ai-button
          aria-label={aiCollabActive ? t("toolbar.aiCollabLabel") : undefined}
          className={`px-3 font-normal ${
            aiCollabActive
              ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/25"
              : "bg-brand hover:bg-brand text-on-accent"
          }`}
        >
          {aiCollabActive ? (
            <>
              <span className="max-[760px]:hidden">{t("toolbar.aiCollabLabel")}</span>
              <span className="hidden max-[760px]:inline" aria-hidden>{t("toolbar.aiLabel")}</span>
            </>
          ) : t("toolbar.aiLabel")}
          {aiCollabActive && <span className="text-emerald-400 leading-none animate-pulse">●</span>}
          {aiRunning > 0 && (
            <span className="inline-flex items-center justify-center min-w-[1rem] h-4 px-1 rounded-full bg-fg/25 text-[10px] leading-none animate-pulse">
              {aiRunning}
            </span>
          )}
        </Button>
        </BarTip>
      )}

      <SettingsMenu onHelp={onHelp} />
    </div>
  );
}

type FileMenuProps = Pick<ToolbarProps, "onSave" | "onGenerate" | "hasCharts" | "onExportHtml" | "onExportPdf" | "onExportPng" | "onSaveProject" | "onSaveProjectAs" | "onOpenProject" | "template" | "generating" | "hasSpec"> & {
  htmlTransition: Transition;
  onHtmlTransition: (v: Transition) => void;
  charts?: ChartsMode;
  onCharts?: (v: ChartsMode) => void;
};

/** The File menu's body (rendered inside the DropdownMenu; on its own it needs a `DropdownMenu` root around it). */
export function FileMenuPanel({
  onSave, onGenerate, onExportHtml, onExportPdf, onExportPng, onSaveProject, onSaveProjectAs, onOpenProject, template, generating, hasSpec, htmlTransition, onHtmlTransition, hasCharts, charts = "shapes", onCharts,
}: FileMenuProps) {
  const { t } = useTranslation();
  return (
    <>
      {/* #674: each section is a role="group" (as in the master menu) so the UX budget counts it (≤ 7 items).
          #692: both sections show their heading (開く・保存／書き出す) so the menu's scope is visible. */}
      <BarMenuSection label={t("toolbar.projectSection")} first heading>
        {onOpenProject && (
          <BarMenuItem onClick={() => onOpenProject()} className="justify-between">
            <span>📂 {t("toolbar.openProject")}</span>
            <span className="text-faint text-xs">.scft</span>
          </BarMenuItem>
        )}
        {onSaveProject && (
          <BarMenuItem onClick={() => onSaveProject()} disabled={!hasSpec} className="justify-between">
            <span>💾 {t("toolbar.saveProject")}</span>
            <span className="text-faint text-xs">.scft</span>
          </BarMenuItem>
        )}
        {onSaveProjectAs && (
          <BarMenuItem onClick={() => onSaveProjectAs()} disabled={!hasSpec} className="justify-between">
            <span>{t("menu.opensDialog", { title: t("toolbar.saveProjectAs") })}</span>
            <span className="text-faint text-xs">.scft</span>
          </BarMenuItem>
        )}
      </BarMenuSection>
      {/* #843: the template's one entry in the bar. A dialog, not a submenu: menus stay two levels deep (ADR-0039). */}
      {template && (
        <BarMenuSection label={t("masterPicker.dialogTitle")} first={false}>
          <BarMenuItem data-testid="file-template" onClick={() => template.onOpen()} disabled={!!template.gate} className="justify-between gap-3">
            <span className="shrink-0">{t("menu.opensDialog", { title: t("toolbar.template") })}</span>
            <span className={`min-w-0 text-fg2 text-xs ${template.gate ? "" : "truncate"}`}>{template.gate ? t(templateGateReason(template.gate)) : template.name}</span>
          </BarMenuItem>
        </BarMenuSection>
      )}
      <BarMenuSection label={t("toolbar.exportSection")} first={false} heading>
        <BarMenuItem onClick={() => onGenerate(charts)} disabled={!hasSpec || generating} className="justify-between">
          <span>📊 PPTX</span>
          <span className="text-faint text-xs">.pptx</span>
        </BarMenuItem>
        {onCharts && hasCharts?.() && (
          <MenuChoiceRow label={t("toolbar.charts")} group={t("toolbar.chartsGroup")} value={charts} onChange={onCharts} disabled={!hasSpec || generating}
            options={[{ v: "shapes", label: t("toolbar.chartsShapes") }, { v: "native", label: t("toolbar.chartsNative") }]} />
        )}
        {onExportPdf && (
          <BarMenuItem onClick={() => onExportPdf()} disabled={!hasSpec || generating} className="justify-between">
            <span>{t("toolbar.exportPdf")}</span>
            <span className="text-faint text-xs">{t("toolbar.exportPdfExt")}</span>
          </BarMenuItem>
        )}
        {onExportPng && (
          <BarMenuItem onClick={() => onExportPng()} disabled={!hasSpec || generating} className="justify-between">
            <span>{t("toolbar.exportPng")}</span>
            <span className="text-faint text-xs">{t("toolbar.exportPngExt")}</span>
          </BarMenuItem>
        )}
        {onExportHtml && (
          <>
            {/* #650: the transition is picked in the row below (no flyout → nesting stays ≤ 2); click exports with it. */}
            <BarMenuItem onClick={() => onExportHtml(htmlTransition)} disabled={!hasSpec}>
              <span>🌐 HTML</span>
            </BarMenuItem>
            <HtmlTransitionPicker value={htmlTransition} onChange={onHtmlTransition} disabled={!hasSpec} />
          </>
        )}
        <BarMenuItem onClick={() => onSave()} className="justify-between">
          <span>📄 Markdown</span>
          <span className="text-faint text-xs">.md</span>
        </BarMenuItem>
      </BarMenuSection>
    </>
  );
}
