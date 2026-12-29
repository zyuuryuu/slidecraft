/**
 * InitializeModal — the "Draft" phase as a modal (not a persistent mode). (UI label
 * "Draft"; the component keeps its original name.)
 *
 * The product's single content entry point: bring Markdown in (paste / open file / AI /
 * 原稿を整形), see how it splits into slides (live preview + structure review), then
 * "スライドを作成" to commit the deck and return to the visual Edit home. Markdown lives
 * ONLY here — after commit the deck is the source of truth ([[primary-surface-deck]]).
 *
 * #724: the shadcn Dialog (Base UI) — focus trap, Esc (= cancel) and the Portal are the component's. A click on the
 * backdrop does NOT close it (as before): cancel restores the pre-open snapshot, so a stray click would drop the draft.
 * Focus starts on the dialog itself (not its first control = the 🎨 menu, whose tooltip would open and take the first Esc).
 */

import { useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import Editor from "./Editor";
import ReviewBar from "./ReviewBar";
import SlidePreview from "./SlidePreview";
import ResizableSplit from "./ResizableSplit";
import MasterPicker from "./MasterPicker";
import IntakeSummaryBar, { type IntakeBusy, type IntakeResult } from "./IntakeSummaryBar";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import type { MasterEntry } from "./useMasterRegistry";
import type { DeckIR } from "../engine/slide-schema";
import type { TemplateData } from "../engine/template-loader";
import type { DeckIssue } from "../engine/deck-diagnostics";

interface InitializeModalProps {
  isOpen: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  mdText: string;
  onMdChange: (value: string) => void;
  onOpenFile: () => void;
  onStructure: () => void;
  /** The whole manuscript is on one slide and its headings can divide it: 「原稿を整形」 is offered beside the warning too. */
  canTidy?: boolean;
  onGenerateAI: () => void;
  masters: MasterEntry[];
  activeMasterId: string;
  templateName: string;
  onSelectMaster: (id: string) => void;
  onImportMaster: () => void;
  onRemakeMaster: () => void;
  onRemoveMaster?: (id: string) => void; // delete an imported master
  intakeBusy?: IntakeBusy | null; // intake progress/result surfaced INSIDE the modal (it covers the main banner)
  intakeResult?: IntakeResult | null;
  onIntakeDismiss?: () => void;
  deck: DeckIR | null;
  templateData: TemplateData | null;
  parseError: string | null;
  activeSlide: number;
  onSlideClick: (index: number) => void;
  warnIssues: DeckIssue[];
  tipIssues: DeckIssue[];
  onFixDeterministic: (issue: DeckIssue) => void;
  onCursorLine: (line: number) => void;
  gotoLine?: { line: number; ts: number };
  children?: ReactNode; // dialogs that open on top of this one (nested, #832)
}

const action = "px-2.5 py-1 rounded bg-surface text-accent-soft hover:bg-edge border border-accent/40";

export default function InitializeModal({
  isOpen, onCancel, onConfirm, mdText, onMdChange, onOpenFile, onStructure, canTidy, onGenerateAI,
  masters, activeMasterId, templateName, onSelectMaster, onImportMaster, onRemakeMaster, onRemoveMaster,
  intakeBusy, intakeResult, onIntakeDismiss,
  deck, templateData, parseError, activeSlide, onSlideClick, warnIssues, tipIssues,
  onFixDeterministic, onCursorLine, gotoLine, children,
}: InitializeModalProps) {
  const { t } = useTranslation();
  const popupRef = useRef<HTMLDivElement>(null);
  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onCancel(); }} disablePointerDismissal>
      <DialogContent
        showCloseButton={false}
        ref={popupRef}
        initialFocus={popupRef}
        aria-label={t("initModal.dialogLabel")}
        className="flex flex-col gap-0 p-0 text-base w-[calc(100%-2rem)] sm:w-[calc(100%-3rem)] max-w-6xl sm:max-w-6xl bg-void ring-0 border border-accent/40 rounded-lg shadow-2xl"
        style={{ height: "86vh" }}
      >
        {/* Header + input methods (one tidy row). #612: the master menu here is select / import / Re-make / delete —
            adjust / augment / create show their panel, banner or dialog in the main view, behind this modal. */}
        <div className="flex items-center gap-2 px-4 py-2 border-b border-edge text-xs shrink-0">
          <span className="text-sm text-accent-soft font-medium mr-1">{t("toolbar.draft")}</span>
          <MasterPicker masters={masters} activeId={activeMasterId} name={templateName} onSelect={onSelectMaster} onImport={onImportMaster} onRemake={onRemakeMaster} onRemove={onRemoveMaster} />
          <span className="w-px h-4 bg-edge mx-1" />
          <button onClick={onOpenFile} className={action} title={t("initModal.importMarkdownTitle")}>{t("initModal.importMarkdown")}</button>
          <button onClick={onGenerateAI} className={action} title={t("initModal.generateAiTitle")}>{t("initModal.generateAi")}</button>
          <button onClick={onStructure} className={action} title={t("initModal.tidyDraftTitle")}>{t("initModal.tidyDraft")}</button>
          <div className="flex-1" />
          <DialogClose aria-label={t("dialog.close")} className="text-muted hover:text-fg text-lg leading-none">×</DialogClose>
        </div>

        {/* Intake progress/result for a Re-make triggered from THIS modal (the main-view banner is behind it). */}
        {onIntakeDismiss && (
          <IntakeSummaryBar busy={intakeBusy ?? null} result={intakeResult ?? null} onDismiss={onIntakeDismiss} template={templateData} />
        )}

        {/* Structure review of the resulting split (awareness + per-chip →表). The
            full deterministic tidy is the "🧹 原稿を整形" button above. */}
        <ReviewBar
          warnIssues={warnIssues}
          tipIssues={tipIssues}
          onJump={onSlideClick}
          onFixDeterministic={onFixDeterministic}
          onTidy={canTidy ? onStructure : undefined}
        />

        {/* Markdown source ⇄ live slide-split preview (flex-1 child → fills the middle) */}
        <ResizableSplit
          storageKey="slidecraft_split_init"
          left={
            <>
              <div className="px-3 py-1 bg-panel text-xs border-b border-edge">
                <span className="text-muted">{t("initModal.editorHeader")}</span>
                <span className="text-dim"> {t("initModal.editorHint")}</span>
              </div>
              <div className="flex-1 min-h-0">
                <Editor value={mdText} onChange={onMdChange} language="markdown" onCursorLine={onCursorLine} gotoLine={gotoLine} layoutNames={templateData?.layouts.map((l) => l.name)} />
              </div>
            </>
          }
          right={
            <>
              <div className="px-3 py-1 bg-panel text-xs text-muted border-b border-edge">{t("initModal.previewHeader")}</div>
              <div className="flex-1 min-h-0 bg-canvas">
                <SlidePreview deck={deck} template={templateData} error={parseError} activeSlide={activeSlide} onSlideClick={onSlideClick} />
              </div>
            </>
          }
        />

        {/* Commit / discard */}
        <div className="flex items-center gap-2 px-4 py-2 border-t border-edge shrink-0">
          {!deck && (
            <span className="text-[11px] text-warn truncate">
              {parseError ? t("initModal.parseError", { parseError }) : t("initModal.emptyContent")}
            </span>
          )}
          <div className="flex-1" />
          <DialogClose className="px-3 py-1 text-xs bg-field hover:bg-edge text-fg2 rounded">{t("initModal.cancel")}</DialogClose>
          <button
            onClick={onConfirm}
            disabled={!deck}
            className="px-4 py-1 text-xs bg-accent hover:bg-accent-hi disabled:opacity-40 text-on-accent font-medium rounded"
          >
            {t("initModal.commit")}
          </button>
        </div>
      </DialogContent>
      {children}
    </Dialog>
  );
}
