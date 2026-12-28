import ReviewBar from "./components/ReviewBar";
import SlidePreview from "./components/SlidePreview";
import SlideList from "./components/SlideList";
import GenerateSlideMenu from "./components/GenerateSlideMenu";
import SlideEditPane from "./components/SlideEditPane";
import ResizableSplit from "./components/ResizableSplit";
import Toolbar from "./components/Toolbar";
import DocTabs from "./components/DocTabs";
import StatusBar from "./components/StatusBar";
import LlmAssistDialog from "./components/LlmAssistDialog";
import AiPanel from "./components/AiPanel";
import AiHub, { type AiHubRequest } from "./components/AiHub";
import { useAiHostLists } from "./components/useAiHostLists";
import { memoBadges } from "./components/ai-hub-view";
import CollabApprovalDialog from "./components/CollabApprovalDialog";
import DocumentRequestDialog from "./components/DocumentRequestDialog";
import { collabEditLocked } from "./components/collab-lock";
import SaveBeforeCloseDialog from "./components/SaveBeforeCloseDialog";
import InitializeModal from "./components/InitializeModal";
import RefineProposal from "./components/RefineProposal";
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useDeckController } from "./components/useDeckController";
import { stripTemplateExt, TEMPLATE_EXTS } from "./shared/template-file";
import { useMasterRegistry, BUILTIN_MASTER } from "./components/useMasterRegistry";
import { loadDefaultMaster } from "./components/default-master";
import TemplateDialog from "./components/TemplateDialog";
import TemplateName from "./components/TemplateName";
import { useTranslation } from "react-i18next";
import { useCollabDocs } from "./components/useCollabDocs";
import { useFollowAi } from "./components/useFollowAi";
import { useAiGeneration, classifyAiFailure } from "./components/useAiGeneration";
import { useDeckRefine } from "./components/useDeckRefine";
import { pickBinaryFile, confirmDialog, runningInTauri } from "./ipc/commands";
import { takePendingOpenPaths, onOpenFileRequested } from "./ipc/file-open";
import { openDocs } from "./ipc/docs";
import { useRecovery } from "./components/useRecovery";
import RecoveryDialog from "./components/RecoveryDialog";
import { useFileKeys } from "./components/useFileKeys";
import { describeRepairPlan, describeAugmentPlan } from "./components/apply-template";
import { planTemplateAugmentation } from "./components/augment-offer";
import type { AugmentPlan } from "./engine/layout-augment-plan";
import type { IntakeResult, IntakeBusy } from "./components/IntakeSummaryBar";
import NoticeSlot from "./components/NoticeSlot";
import { useUpdateBanner } from "./components/useUpdateBanner";
import StartScreen from "./components/StartScreen";
import { ONBOARDING_SAMPLE_MD } from "./components/onboarding-sample";
import TemplateCreator from "./components/TemplateCreator";
import { useTemplateAdjust } from "./components/useTemplateAdjust";
import { writeTemplate, type TemplateSpec } from "./engine/template-writer";
import { materializeDerivedSlides } from "./engine/deck-sections";
import { masterOverrides } from "./engine/slide-masters";

/** Measure an image's intrinsic aspect (w/h) from a data URL, for aspect-lock + cover cropping (案B).
 *  Resolves undefined if it can't decode (e.g. SVG without intrinsic size) — the image still inserts. */
function measureImageAspect(dataUrl: string): Promise<number | undefined> {
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => res(im.naturalWidth && im.naturalHeight ? im.naturalWidth / im.naturalHeight : undefined);
    im.onerror = () => res(undefined);
    im.src = dataUrl;
  });
}

export default function App() {
  const controller = useDeckController();
  const {
    subMode, showLlmAssist, setShowLlmAssist, showAiPanel, setShowAiPanel,
    slideEditView, setSlideEditView, mdText, deck, templateData, parseError, editNotice, setEditNotice, generating,
    filePath, activeSlide, setActiveSlide, selected, setSelected, selectSlide, gotoLine, templateName,
    undoDeck, redoDeck, canUndo, canRedo, handleEditorChange, applyMasterBytes, applyMasterBytesWithRepair, applyMasterBytesAsRemake, applyMasterBytesAsAugmented, applyMasterBytesAsAdjusted, applyDefaultMaster, linkMaster, restoreTemplate, masterId = "",
    handleOpen, handleSave, handleGenerate, hasCharts, handleExportHtml, handleExportPdf, handleExportPng, handleSaveProject, handleSaveProjectAs, handleOpenProject, handleOpenAny, handleOpenProjectFile, hasContent,
    handleLlmImport, handleStartEditing, handleEnterImport, handleCancelInitialize,
    handleStructureManuscript, handleSlideUpdate, handleDiagramChange, handleInsertImage, handleImageRectChange, handleApplySlide, previewSlideEdit, deckHint,
    handleAddSlide, handleDeleteSlide, handleDuplicateSlide, handleMoveSlide,
    handleGenerateToc, handleRegenerateStaticToc,
    diagnostics, handleFixIssue, handleVisualizeSlide, currentSlideMd, currentSlideFields, currentSlideData,
    handleSlideMdChange, currentSlide, currentLayoutName, currentLayout, layoutSuggestions, handleCursorLine, handleSlideClick,
    catalog, setDeck, docs, activeId, switchDoc, openDoc, editLockedRef, collabRef,
  } = controller;
  const { t } = useTranslation();
  // 表示用の materialize 済み deck（#275）: 左サムネイル一覧（SlideList）と右プレビュー（SlidePreview）
  // が同じ内容を描くよう、ここで1回だけ materializeDerivedSlides を通して両ペインへ渡す。materialize
  // は 1:1 変換（枚数不変）なので activeSlide/selected の index はそのまま使い回せる。編集エディタ
  // （SlideEditPane）は <!-- toc --> マーカーを編集するため生の deck のまま。
  const displayDeck = useMemo(() => (deck ? materializeDerivedSlides(deck, catalog) : deck), [deck, catalog]);
  const { show: showUpdateBanner, latestVersion, dismiss: dismissUpdateBanner } = useUpdateBanner();

  // Master registry (Slice 1a): the global set of slide masters the draft can pick from (bundled
  // sample + any imported this session). Selecting/importing applies it to the active doc (gated). Which entry a document
  // uses (✓) is the document's own `masterId`: none for a .scft, which carries its template with it (#1084).
  const { masters, importMaster: registerMaster, getBytes: getMasterBytes, removeMaster } = useMasterRegistry();
  // Intake transparency: `busy` drives the live progress bar during an import/remake; `result` is the
  // last completed intake. The summary bar is dismissable (`dismissed`) yet the result persists so the
  // template dialog's ⓘ can re-show it. A new intake un-dismisses.
  const [intakeBusy, setIntakeBusy] = useState<IntakeBusy | null>(null);
  const [intakeResult, setIntakeResult] = useState<IntakeResult | null>(null);
  const [intakeDismissed, setIntakeDismissed] = useState(false);
  const showIntake = useCallback((r: IntakeResult) => { setIntakeResult(r); setIntakeDismissed(false); }, []);
  const handleSelectMaster = useCallback(async (id: string) => {
    const entry = masters.find((m) => m.id === id);
    if (!entry) return;
    const bytes = await getMasterBytes(id).catch(() => null);
    if (!bytes) return;
    const r = await applyMasterBytes(bytes, entry.name);
    if (r.ok) linkMaster(activeId, entry);
  }, [masters, getMasterBytes, applyMasterBytes, linkMaster, activeId]);
  // Delete an imported master (built-ins are protected in the registry → the ✓ default always survives).
  // If the deleted one was active, re-select the default built-in so the deck never mirrors a gone master.
  const handleRemoveMaster = useCallback((id: string) => {
    removeMaster(id);
    if (id === masterId) void handleSelectMaster(BUILTIN_MASTER.id);
  }, [removeMaster, masterId, handleSelectMaster]);
  const importPicked = useCallback(async (picked: { name: string; bytes: Uint8Array } | null) => {
    if (!picked || intakeBusy) return; // one intake at a time
    setIntakeBusy({ mode: "import", phase: { phase: "loading" } });
    try {
      // rejected でも修復可能なら確認のうえ「整形して取り込む」（テーマ2 スライス1）。適用に成功した
      // bytes（修復されていればそちら）だけをレジストリに登録する — 使えないマスターを選択肢に残さない。
      const r = await applyMasterBytesWithRepair(picked.bytes, picked.name, (plan) =>
        confirmDialog(describeRepairPlan(plan), t("app.repairTemplateTitle")));
      if (!r.ok) return;
      const name = stripTemplateExt(picked.name);
      linkMaster(activeId, registerMaster(name, r.repairedBytes ?? picked.bytes));
      if (r.summary) showIntake({ mode: "import", name, summary: r.summary, ts: Date.now() });
    } finally {
      setIntakeBusy(null);
    }
  }, [intakeBusy, registerMaster, applyMasterBytesWithRepair, linkMaster, activeId, showIntake, t]);
  const handleImportMaster = useCallback(async () => { if (!intakeBusy) await importPicked(await pickBinaryFile([...TEMPLATE_EXTS], "PowerPoint")); }, [intakeBusy, importPicked]);
  // Re-make（第2の口）: .pptx を取り込むが、フォント・配色・背景だけ受け継いで SlideCraft 自前の
  // レイアウトで作り直す。生成された canonical テンプレの bytes をレジストリに登録する。
  const handleRemakeMaster = useCallback(async () => {
    if (intakeBusy) return;
    const picked = await pickBinaryFile([...TEMPLATE_EXTS], "PowerPoint");
    if (!picked) return;
    setIntakeBusy({ mode: "remake", phase: { phase: "composing" } });
    try {
      const r = await applyMasterBytesAsRemake(picked.bytes, picked.name);
      if (!r.ok || !r.remadeBytes) return;
      const name = stripTemplateExt(picked.name);
      linkMaster(activeId, registerMaster(name + t("app.remakeSuffix"), r.remadeBytes));
      if (r.summary) showIntake({ mode: "remake", name, summary: r.summary, ts: Date.now() });
    } finally {
      setIntakeBusy(null);
    }
  }, [intakeBusy, registerMaster, applyMasterBytesAsRemake, linkMaster, activeId, showIntake, t]);
  // #568「テンプレを強化」: 有効なテンプレに無い N 列レイアウトを合成 → 確認 → 検査ゲート → 派生 bytes を登録。
  const handleAugmentMaster = useCallback(async (plan: AugmentPlan) => {
    if (intakeBusy || !templateData) return;
    if (!(await confirmDialog(describeAugmentPlan(plan), t("app.augmentTemplateTitle")))) return;
    setIntakeBusy({ mode: "augment", phase: { phase: "composing" } });
    try {
      const name = templateName || "template";
      // Apply exactly what the confirmation listed (the plan's structures + rule), not a fresh default plan.
      const r = await applyMasterBytesAsAugmented(await templateData.zip.generateAsync({ type: "uint8array" }), name, { structures: plan.add.map((a) => a.structure), rule: plan.rule });
      if (!r.ok || !r.augmentedBytes) { if (r.reason) setEditNotice(r.reason); return; }
      linkMaster(activeId, registerMaster(name + t("app.augmentSuffix"), r.augmentedBytes));
      if (r.summary) showIntake({ mode: "augment", name, summary: r.summary, ts: Date.now() });
    } finally {
      setIntakeBusy(null);
    }
  }, [intakeBusy, templateData, templateName, applyMasterBytesAsAugmented, registerMaster, linkMaster, activeId, showIntake, setEditNotice, t]);
  // テンプレ調整（#570 段 2）: 今の資料のテンプレート＋レシピ → 派生をプレビューに即反映し、適用で「（調整）」として登録。
  const adjust = useTemplateAdjust({
    docs, activeId, registerMaster, linkMaster, applyAdjusted: applyMasterBytesAsAdjusted, restore: restoreTemplate,
  });
  const adjustingHere = adjust.session?.docId === activeId; // the band and the locks belong to that tab only
  // 新規テンプレ作成（テーマ2 S4）: スペック → template-writer で生成 → 通常のゲート経由で適用＋登録。
  const [showTemplateCreator, setShowTemplateCreator] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const openTemplates = useCallback(() => setShowTemplates(true), []);
  const closeTemplates = useCallback(() => setShowTemplates(false), []);
  const handleCreateTemplate = useCallback(async (spec: TemplateSpec) => {
    const bytes = await writeTemplate(spec);
    const r = await applyMasterBytes(bytes, spec.name);
    if (r.ok) linkMaster(activeId, registerMaster(spec.name, bytes));
    setShowTemplateCreator(false);
  }, [registerMaster, applyMasterBytes, linkMaster, activeId]);

  // One shared AI instance for every surface (AiPanel / LlmAssist) so provider + key
  // config can never diverge.
  const ai = useAiGeneration(catalog);
  // Scope the AI task list/history to the active document (no cross-project bleed).
  const { setActiveDocId } = ai;
  useEffect(() => {
    setActiveDocId(activeId);
  }, [activeId, setActiveDocId]);
  // テンプレ作成の AI 提案（テーマ2 S5）: postProcess("template-spec") が検証・正規化済みの
  // TemplateSpec JSON を返すので、ここでは parse してフォームへ渡すだけ。
  const { submitAndWait: aiSubmitAndWait } = ai;
  const handleProposeTemplateSpec = useCallback(
    async (description: string): Promise<TemplateSpec> =>
      JSON.parse(await aiSubmitAndWait(description, "template-spec", t("app.taskTemplateProposal"))) as TemplateSpec,
    [aiSubmitAndWait, t],
  );
  // Transient toast (2.8s; 10s when an AI app was just allowed). Declared here (before handlers that call it) so the AI Re-make handler and
  // the collab bridge below can both depend on `notify` without a temporal-dead-zone reference.
  const [toast, setToast] = useState<{ message: string; ts: number; connected?: boolean } | undefined>(undefined);
  const notify = useCallback((message: string) => setToast({ message, ts: Date.now() }), []);
  const startAdjust = () => {
    if (!adjust.session) return void adjust.start();
    switchDoc(adjust.session.docId); // one at a time → to the one that is open
    notify(t("app.adjustElsewhere"));
  };
  // Startup: load the default built-in through the registry (#117) — once (StrictMode-guarded), and
  // never silent: a fetch/gate failure surfaces as a toast instead of a blank template-less preview.
  const startupLoadRef = useRef(false);
  useEffect(() => {
    if (startupLoadRef.current) return;
    startupLoadRef.current = true;
    void loadDefaultMaster({ getBytes: getMasterBytes, apply: (bytes) => applyDefaultMaster(bytes, BUILTIN_MASTER), notify });
  }, [getMasterBytes, applyDefaultMaster, notify]);
  // Help/? (issue #114) — never-silent: if opener/window.open can't actually open the docs
  // site, surface the URL instead of failing quietly.
  const handleHelp = useCallback(async () => {
    const { opened, url } = await openDocs();
    if (!opened) notify(t("app.helpUrlFallback", { url }));
  }, [notify, t]);
  // Multi-select batch edit (apply ONE instruction to every selected slide) → proposal.
  const refine = useDeckRefine({
    deck, catalog, templateData, setDeck,
    aiFix: async (req, meta) => {
      const label = t("app.taskEditSlide", { n: meta.slideIndex + 1 })
        + (meta.attempt > 1 ? t("app.taskRetrySuffix", { attempt: meta.attempt - 1 }) : "")
        + (meta.candidate ? t("app.taskCandidateSuffix", { candidate: meta.candidate + 1 }) : "");
      try {
        // The refine/condense residue uses the Markdown-ONLY sub-prompt (no JSON-ops branch)
        // so a small in-app model can't mis-pick the design-ops format; a freeform batch edit
        // keeps the dual-mode "slide" prompt (it may want design ops). Validate-and-retry lives
        // in refineDeck for both paths.
        const mode = meta.kind === "condense" ? "condense" : "slide";
        return { ok: true, markdown: await ai.submitAndWait(req, mode, label, meta.signal) };
      } catch (e) {
        const c = classifyAiFailure(e, meta.signal);
        return c.cancelled ? { ok: false, cancelled: true } : { ok: false, cancelled: false, retryable: c.retryable, message: c.message };
      }
    },
    aiReady: ai.connection.ok,
    bestOfN: ai.bestOfN, // whole-deck refine reuses the best-of-N setting (ADR-0019 Option B)
  });

  // P2.4 collaboration: the GUI hosts a local MCP sidecar; an upstream AI connects, and its edits show live in the tab of the
  // document it may use. A document reaches it only when the human shares it (ADR-0047 D2). Desktop-only.
  // #407: follow the AI's edits (jump to + flash the changed slides); a user setting in the 協働 panel.
  const follow = useFollowAi((i) => { setActiveSlide(i); setSelected(new Set([i])); });
  const { collab, tabs: collabTabs, sharing, bridge: collabBridge, marks, closeGuard } = useCollabDocs({ controller, masters, getMasterBytes, onFollow: follow.onFollow, notify });
  const collaborating = collabEditLocked(collab); // #727: an allowed AI is calling — not merely "the host runs"
  // The ONE place editLocked comes from; ref-gated handlers, button disables, and UI locks all derive from it so they can
  // never diverge again. #774: per tab — only a document shared with an AI is locked. Synced into the ref below.
  const editLocked = collabTabs.locked;
  // ADR-0042 D2-D4 / #862: read once here — the ✨ AI panel and the thumbnail badges show the same lists.
  const aiLists = useAiHostLists(collab.callHost, collabTabs.activeHostDocId, collab.status === "connected", deck);
  const slideMemos = useMemo(() => memoBadges(aiLists.memos), [aiLists.memos]);
  const pendingApprovals = collab.approvals?.pending.length ?? 0; // #689: the band, the dialog and the 協働 status line
  // 📝 原稿 gate — shared by the toolbar button and the AI dock's no-slide hint (#690) so they never diverge.
  const draftGate = adjustingHere ? "busy" : editLocked ? "newTab" : undefined; // #774: locked → the draft opens a new tab

  // Sync the latest observe-lock + bridge into the controller's refs from an EFFECT (not during
  // render → satisfies react-hooks/refs). Handlers read them at event time, after this effect runs.
  useEffect(() => {
    editLockedRef.current = editLocked;
    collabRef.current = collabBridge;
  }, [editLocked, collabBridge, editLockedRef, collabRef]);
  const handleCollabUndo = async () => {
    const r = await collab.serverUndo();
    if (!r.ok) notify(t("app.nothingToUndo"));
  };
  const handleCollabRedo = async () => {
    const r = await collab.serverRedo();
    if (!r.ok) notify(t("app.nothingToRedo"));
  };
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(undefined), toast.connected ? 10_000 : 2800); // #988: 「もう一度頼む」 has to be read
    return () => clearTimeout(t);
  }, [toast]);

  const recovery = useRecovery({ docs, openDoc, notify });
  // 💾 and Ctrl+S write to the known file without a dialog, so say that it happened.
  const saveAndSay = async (save: () => Promise<string | undefined>) => {
    const name = await save();
    if (name) notify(t("deckIo.saved", { name }));
  };
  useFileKeys(subMode === "import" ? null : {
    save: () => void saveAndSay(handleSaveProject), saveAs: () => void saveAndSay(handleSaveProjectAs ?? handleSaveProject), open: () => void handleOpenProject(),
  });

  // Paste an image (⌘/Ctrl+V) → insert onto the current slide as a data URI. Only intercepts an IMAGE
  // clipboard item; text paste (into the editor / fields) falls through untouched. Robust across webviews.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (!item.type.startsWith("image/")) continue;
        const blob = item.getAsFile();
        if (!blob) continue;
        e.preventDefault();
        const reader = new FileReader();
        reader.onload = async () => { if (typeof reader.result === "string") { handleInsertImage(reader.result, "", await measureImageAspect(reader.result)); notify(t("app.imagePasted")); } };
        reader.readAsDataURL(blob);
        return;
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [handleInsertImage, notify, t]);

  // OS file association (ADR-0024): a .scft opened via double-click / "open with" is handed to us by
  // the Rust side (argv on Win/Linux, the Apple open event on macOS) and queued. Drain it on mount
  // (cold launch — whatever the app was opened WITH) and on every "scft://open-file" poke (warm
  // launch — app already running). The drain is the source of truth; the event is just a wake-up, so
  // overlapping signals still open each file exactly once (the queue empties on first drain).
  useEffect(() => {
    let cancelled = false;
    const drainAndOpen = async () => {
      for (const path of await takePendingOpenPaths()) {
        if (cancelled) return;
        await handleOpenProjectFile(path);
      }
    };
    void drainAndOpen();
    let unlisten: (() => void) | undefined;
    void onOpenFileRequested(() => { void drainAndOpen(); }).then((un) => {
      if (cancelled) un(); else unlisten = un;
    });
    return () => { cancelled = true; unlisten?.(); };
  }, [handleOpenProjectFile]);

  // Drag & drop an image FILE onto the app → insert onto the current slide as a data URI. Desktop: the
  // OS drop is intercepted by Tauri (HTML5 'drop' doesn't fire) → use the native onDragDropEvent + fs
  // read. Browser: the HTML5 'drop' with dataTransfer.files. (Native HTML5 file-drop is unreliable in the
  // Tauri webviews — same reason the slide reorder uses pointer events.)
  useEffect(() => {
    const IMG_MIME: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", bmp: "image/bmp" };
    if (runningInTauri()) {
      let unlisten: (() => void) | undefined;
      let cancelled = false;
      void (async () => {
        const { getCurrentWebview } = await import("@tauri-apps/api/webview");
        const un = await getCurrentWebview().onDragDropEvent(async (e) => {
          if (e.payload.type !== "drop") return;
          const { readFile } = await import("@tauri-apps/plugin-fs");
          for (const p of e.payload.paths) {
            const mime = IMG_MIME[p.split(".").pop()?.toLowerCase() ?? ""];
            if (!mime) continue;
            try {
              const bytes = await readFile(p);
              let bin = ""; for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
              const url = `data:${mime};base64,${btoa(bin)}`;
              handleInsertImage(url, "", await measureImageAspect(url));
              notify(t("app.imageInserted"));
            } catch { notify(t("app.imageLoadFailed")); }
            break; // one image per drop
          }
        });
        if (cancelled) un(); else unlisten = un;
      })();
      return () => { cancelled = true; unlisten?.(); };
    }
    const onDragOver = (e: DragEvent) => { if (e.dataTransfer?.types.includes("Files")) e.preventDefault(); };
    const onDrop = (e: DragEvent) => {
      const files = e.dataTransfer?.files;
      if (!files?.length) return;
      for (const f of Array.from(files)) {
        if (!f.type.startsWith("image/")) continue;
        e.preventDefault();
        const reader = new FileReader();
        reader.onload = async () => { if (typeof reader.result === "string") { handleInsertImage(reader.result, "", await measureImageAspect(reader.result)); notify(t("app.imageInserted")); } };
        reader.readAsDataURL(f);
        break;
      }
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => { window.removeEventListener("dragover", onDragOver); window.removeEventListener("drop", onDrop); };
  }, [handleInsertImage, notify, t]);

  // AI-fix handoff (ReviewBar "✨直す"): select the slide + open AI Assist with a fix
  // prompt pre-filled, so the human sees/edits the instruction before generating. `ts`
  // re-seeds even when the same issue is clicked twice.
  const [aiSeed, setAiSeed] = useState<{ prompt: string; ts: number } | undefined>(undefined);
  // Which half of the ✨ panel to show (✨直す → in-app AI, a memo badge → the AI-app section); gone once the panel closes.
  const [aiRequest, setAiRequest] = useState<AiHubRequest | undefined>(undefined);
  const handleAiFix = (slideIndex: number, prompt: string) => {
    selectSlide(slideIndex);
    setShowAiPanel(true);
    setAiRequest({ section: "inApp", ts: Date.now() });
    setAiSeed({ prompt, ts: Date.now() });
  };

  // #978: an AI app got connected → the connect drawer closes by itself, and one line says so under the ✨ AI button.
  const handleAiConnected = useCallback((name: string | null, drawerOpen: boolean) => {
    if (drawerOpen) setShowAiPanel(false);
    setToast({ message: name ? t("connectTargets.connected", { name }) : t("connectTargets.connectedUnnamed"), ts: Date.now(), connected: true });
  }, [setShowAiPanel, t]);
  const openAiApp = () => { setShowAiPanel(true); setAiRequest(collab.available ? { section: "aiApp", ts: Date.now() } : undefined); };

  // Phase-split the diagnostics: Initialize = STRUCTURE (overflow/split + key-value, which
  // "自動で整える" handles), Edit = POLISH (the fine details — condense/title — plus →表).
  // Overflow (split) is Initialize's concern; it's not nagged about in Edit.
  const editIssues = diagnostics.filter((d) => !d.levers.includes("split"));
  const initIssues = diagnostics.filter((d) => d.levers.includes("split") || d.levers.includes("visualize"));
  const warn = (list: typeof diagnostics) => list.filter((d) => d.level === "warn");
  const tip = (list: typeof diagnostics) => list.filter((d) => d.level === "info");

  // #843: the template dialog (📁 File → 🎨, or the name above the preview); gated as the 🎨 button was.
  const templateGate = editLocked ? "shared" : adjustingHere ? "busy" : undefined;
  const masterName = templateName || t("masterPicker.selectMaster");

  // While the Initialize modal is open, make the background non-interactive so Tab /
  // clicks can't reach the (visually obscured) Edit surface behind the dimmer.
  const bgInert = subMode === "import" ? true : undefined;

  return (
    <>
      <div className="flex items-stretch bg-surface border-b border-accent/30" inert={bgInert}>
        <Toolbar
          onSave={handleSave}
          onGenerate={handleGenerate} hasCharts={hasCharts}
          onExportHtml={handleExportHtml} onExportPdf={handleExportPdf} onExportPng={handleExportPng}
          onSaveProject={() => void saveAndSay(handleSaveProject)} onSaveProjectAs={handleSaveProjectAs && (() => void saveAndSay(handleSaveProjectAs))}
          onOpenProject={handleOpenProject /* #774: opens a NEW tab — never the host doc */}
          onAiAssist={() => { setShowAiPanel((v) => !v); setAiRequest(undefined); }}
          aiRunning={ai.tasks.filter((t) => t.status === "running").length}
          aiCollabActive={collaborating}
          generating={generating}
          hasSpec={hasContent}
          onUndo={editLocked ? handleCollabUndo : undoDeck}
          onRedo={editLocked ? handleCollabRedo : redoDeck}
          canUndo={editLocked ? true : canUndo}
          canRedo={editLocked ? true : canRedo}
          onHelp={handleHelp}
          onDraft={handleEnterImport}
          draftGate={draftGate}
          template={{ name: masterName, onOpen: openTemplates, gate: templateGate }}
        />
      </div>

      {/* #613: ONE notice strip under the toolbar (flow, not overlay) — approval > collab lock (#689) > template adjust >
          intake (progress/result) > update notice (ADR-0021); the others wait behind a "+N" badge. */}
      <NoticeSlot
        approval={{ count: pendingApprovals, unsaved: collab.grantsUnsaved, onDismissUnsaved: collab.dismissGrantsUnsaved }} collabLock={editLocked ? { onEnd: sharing.end } : null}
        update={showUpdateBanner && latestVersion ? { latestVersion, onDismiss: dismissUpdateBanner } : null}
        intake={{ busy: intakeBusy, result: intakeDismissed ? null : intakeResult, onDismiss: () => setIntakeDismissed(true),
          template: templateData, unbound: diagnostics.filter((d) => d.id === "unbound-content"), augmentHint: !editLocked && !adjustingHere }}
        adjust={adjustingHere && adjust.session ? { session: adjust.session, inputs: adjust.inputs, onInputs: adjust.setInputs, busy: adjust.busy, onPreview: adjust.preview,
          onApply: (r) => void adjust.apply(r), onCancel: () => void adjust.cancel() } : null}
      />

      {/* ── Edit (home): the visual editing surface is always the main; deck = truth ── */}
      <div className="flex-1 flex flex-col min-h-0" inert={bgInert}>
        <AiHub open={showAiPanel} onClose={() => { setShowAiPanel(false); setAiRequest(undefined); }} onConnected={handleAiConnected} collab={collab} follow={follow}
          pendingApprovals={pendingApprovals} hostDocId={collabTabs.activeHostDocId} hasDeck={!!deck?.slides.length} activeSlide={activeSlide} selected={selected ?? new Set([activeSlide])}
          sharing={sharing} lists={aiLists} onJump={(i) => { setActiveSlide(i); setSelected(new Set([i])); }} request={aiRequest}
          inApp={
          <AiPanel
            currentSlideMd={currentSlideMd}
            currentSlideFields={currentSlideFields}
            currentSlideData={currentSlideData}
            onApplySlide={handleApplySlide}
            onPreviewSlideEdit={previewSlideEdit}
            activeSlideNum={activeSlide + 1}
            selectedCount={selected?.size ?? 1}
            onBatchEdit={editLocked ? undefined : (instruction) => refine.runBatchEdit([...(selected ?? [])].sort((a, b) => a - b), instruction)}
            batchRunning={refine.refining}
            seed={aiSeed}
            ai={ai}
            onOpenDraft={handleEnterImport} draftGate={draftGate}
          />}>
        {/* Multi-document tabs — only rendered when >1 project is open */}
        {/* #774: switching re-points the projection (useCollabTabs); closing a host-doc tab while collaborating says why. */}
        <DocTabs marks={marks} docs={docs} activeId={activeId} onSwitch={switchDoc} onClose={collabTabs.handleCloseDoc} />
        {/* Non-destructive review, where you work — fix in deck (undoable) */}
        <ReviewBar
          warnIssues={warn(editIssues)}
          tipIssues={tip(editIssues)}
          onJump={(i) => selectSlide(i)}
          onFixDeterministic={(issue) => handleVisualizeSlide(issue.slideIndex)}
          onAiFix={handleAiFix}
          onAugment={editLocked || adjustingHere || !templateData ? undefined : () => void handleAugmentMaster(planTemplateAugmentation(templateData))}
        />
        {/* #980: no slides yet → three ways to start instead of three empty panes. */}
        {!deck?.slides.length ? (
          <StartScreen notice={editNotice ?? parseError} onWithAi={openAiApp} onPaste={handleEnterImport} onOpenFile={() => void handleOpenAny(importPicked)}
            onSample={() => { handleEnterImport(); handleEditorChange(ONBOARDING_SAMPLE_MD); }} onDocs={handleHelp} />
        ) : (
        <div className="flex-1 flex min-h-0">
          {/* Slides | (Editor | Preview) — BOTH dividers draggable via a nested ResizableSplit, so the
              slide list can be widened to see full thumbnails or narrowed to give the editor room. */}
          <ResizableSplit
            storageKey="slidecraft_split_slides"
            initialLeftPct={18}
            minLeftPx={showAiPanel ? 230 : undefined /* #978: the AI column takes its width from the editor, not the thumbnails */}
            minPct={8}
            maxPct={45}
            left={
              <>
                <div className="min-h-[33px] px-3 py-1 bg-panel text-xs text-muted border-b border-edge flex items-center justify-between">
                  <span>{t("panel.slides")}</span>
                  {!editLocked && (
                    <div className="flex items-center gap-0.5">
                      <GenerateSlideMenu
                        hasActiveSlide={!!deck && deck.slides.length > 0}
                        onInsert={handleGenerateToc}
                        onRegenerateActive={async () => {
                          if (await confirmDialog(t("generateSlide.regenerateConfirm"), t("generateSlide.regenerateConfirmTitle"))) {
                            handleRegenerateStaticToc(activeSlide);
                          }
                        }}
                      />
                      <button
                        type="button"
                        onClick={handleAddSlide}
                        title={t("slides.add")}
                        className="-my-0.5 flex items-center justify-center rounded text-muted hover:bg-accent hover:text-on-accent text-sm leading-none"
                      >
                        ＋
                      </button>
                    </div>
                  )}
                </div>
                <div className="flex-1 min-h-0 bg-void">
                  <SlideList deck={displayDeck} template={templateData} activeIndex={activeSlide} selected={selected} onSelect={selectSlide}
                    onDelete={handleDeleteSlide} onDuplicate={handleDuplicateSlide} onMove={handleMoveSlide} disabled={editLocked} flash={follow.flash}
                    memos={slideMemos} onOpenMemo={(i) => { selectSlide(i); setShowAiPanel(true); setAiRequest({ section: "aiApp", ts: Date.now() }); }}
                    memoDocId={collab.status === "connected" ? collabTabs.activeHostDocId : undefined} onAddMemo={aiLists.addMemo} />
                </div>
              </>
            }
            right={
          <ResizableSplit
            storageKey="slidecraft_split_edit"
            initialLeftPct={55}
            left={
              <SlideEditPane slide={currentSlide} slideKey={activeSlide} md={currentSlideMd ?? ""} view={slideEditView} onViewChange={setSlideEditView} onMdChange={handleSlideMdChange} layout={currentLayout} layoutNames={templateData?.layouts.map((l) => l.name)} resolvedLayout={currentLayoutName} suggestions={layoutSuggestions} context={{ slideIndex: activeSlide, totalSlides: deck?.slides.length ?? 0, catalog, layouts: templateData?.layouts, themeColors: masterOverrides(currentLayout)?.themeColors ?? templateData?.themeColors }} onChange={(updated) => handleSlideUpdate(activeSlide, updated)} />
            }
            right={
              <>
                <div className="@container/preview min-h-[33px] px-3 py-1 bg-panel text-xs text-muted border-b border-edge flex items-center justify-between gap-2">
                  <span className="truncate">{t("panel.previewSlide", { n: activeSlide + 1 })}</span>
                  <TemplateName name={masterName} gate={templateGate} onOpen={openTemplates} />
                </div>
                <div className="flex-1 min-h-0 bg-canvas">
                  <SlidePreview deck={displayDeck} preMaterialized template={templateData} error={parseError} notice={editNotice} onNoticeDismiss={() => setEditNotice(null)} activeSlide={activeSlide} singleSlide onDiagramChange={handleDiagramChange} onImageRectChange={handleImageRectChange} />
                </div>
              </>
            }
          />
            }
          />
        </div>
        )}
        </AiHub>
      </div>

      <StatusBar filePath={filePath} />

      {/* Initialize phase (modal): Markdown lives only here → 確定 commits the deck */}
      <InitializeModal
        isOpen={subMode === "import"}
        onCancel={handleCancelInitialize}
        onConfirm={handleStartEditing}
        mdText={mdText}
        onMdChange={handleEditorChange}
        onOpenFile={handleOpen}
        onStructure={handleStructureManuscript}
        onGenerateAI={() => setShowLlmAssist(true)}
        masters={masters}
        activeMasterId={masterId}
        templateName={masterName}
        onSelectMaster={handleSelectMaster}
        onImportMaster={handleImportMaster}
        onRemakeMaster={handleRemakeMaster}
        onRemoveMaster={handleRemoveMaster}
        intakeBusy={intakeBusy}
        intakeResult={intakeDismissed ? null : intakeResult}
        onIntakeDismiss={() => setIntakeDismissed(true)}
        deck={deck}
        templateData={templateData}
        parseError={parseError}
        activeSlide={activeSlide}
        onSlideClick={handleSlideClick}
        warnIssues={warn(initIssues)}
        tipIssues={tip(initIssues)}
        onFixDeterministic={handleFixIssue}
        onCursorLine={handleCursorLine}
        gotoLine={gotoLine}
      >
        <LlmAssistDialog
          isOpen={showLlmAssist}
          onClose={() => setShowLlmAssist(false)}
          onImportResult={handleLlmImport}
          templateHint={deckHint}
          catalog={catalog}
          ai={ai}
        />
      </InitializeModal>

      {/* #612/#843: every template operation lives in this dialog (the Draft modal's 🎨 shows a reduced list). */}
      <TemplateDialog
        open={showTemplates && !templateGate}
        onClose={closeTemplates}
        masters={masters}
        activeId={masterId}
        onSelect={handleSelectMaster}
        onImport={handleImportMaster}
        onRemake={handleRemakeMaster}
        onAdjust={startAdjust}
        onAugment={handleAugmentMaster}
        template={templateData}
        onCreate={() => setShowTemplateCreator(true)}
        onShowInfo={intakeResult ? () => setIntakeDismissed(false) : undefined}
        onRemove={handleRemoveMaster}
      />

      <TemplateCreator
        isOpen={showTemplateCreator}
        onCancel={() => setShowTemplateCreator(false)}
        onCreate={handleCreateTemplate}
        onProposeSpec={handleProposeTemplateSpec}
        aiReady={ai.connection.ok}
      />

      <RecoveryDialog {...recovery} />
      <SaveBeforeCloseDialog ask={closeGuard.ask} onAnswer={closeGuard.answer} />
      <CollabApprovalDialog request={collab.approvals?.pending[0] ?? null} waiting={pendingApprovals} openTab={sharing.tabs[0]} onDecide={(id, d, tab) => void sharing.decideApp(id, d, tab)} />
      <DocumentRequestDialog request={pendingApprovals ? null : collab.approvals?.sharing?.requests[0] ?? null} tabs={sharing.tabs} onAnswer={(id, tab) => void sharing.answer(id, tab)} />
      {/* Multi-select batch edit: review the before→after per slide, then 採用 (one undo) */}
      {refine.proposal && (
        <RefineProposal
          proposal={refine.proposal}
          onAccept={collabTabs.guardAccept(refine.acceptProposal)}
          onCancel={refine.cancelProposal}
        />
      )}

      {toast && (
        <div
          key={toast.ts}
          role="status"
          className={`fixed z-[60] px-4 py-2 rounded-lg bg-surface text-sm shadow-2xl ${toast.connected ? "top-[98px] right-4 max-w-[420px] text-fg pointer-events-none" /* below the notice strip and its 停止 */ : "bottom-4 left-1/2 -translate-x-1/2 border border-accent/50 text-warn"}`}
        >
          {toast.connected && <span className="text-ok">✓ </span>}{toast.message}
        </div>
      )}

    </>
  );
}
