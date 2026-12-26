import ReviewBar from "./components/ReviewBar";
import SlidePreview from "./components/SlidePreview";
import SlideList from "./components/SlideList";
import GenerateSlideMenu from "./components/GenerateSlideMenu";
import SlideEditor from "./components/SlideEditor";
import SlideMarkdownEditor from "./components/SlideMarkdownEditor";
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
import { collabEditLocked } from "./components/collab-lock";
import { useCollabTabs } from "./components/useCollabTabs";
import InitializeModal from "./components/InitializeModal";
import RefineProposal from "./components/RefineProposal";
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useDeckController } from "./components/useDeckController";
import { useMasterRegistry, BUILTIN_MASTER } from "./components/useMasterRegistry";
import { loadDefaultMaster } from "./components/default-master";
import MasterPicker from "./components/MasterPicker";
import { useTranslation } from "react-i18next";
import { useCollab } from "./components/useCollab";
import { useFollowAi } from "./components/useFollowAi";
import { useAiGeneration, classifyAiFailure } from "./components/useAiGeneration";
import { useDeckRefine } from "./components/useDeckRefine";
import { pickBinaryFile, confirmDialog, runningInTauri } from "./ipc/commands";
import { takePendingOpenPaths, onOpenFileRequested } from "./ipc/file-open";
import { openDocs } from "./ipc/docs";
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
import { openProject } from "./engine/project-io";
import { materializeDerivedSlides } from "./engine/deck-sections";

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
  const {
    subMode, showLlmAssist, setShowLlmAssist, showAiPanel, setShowAiPanel,
    slideEditView, setSlideEditView, mdText, deck, templateData, parseError, editNotice, setEditNotice, generating,
    filePath, activeSlide, setActiveSlide, selected, setSelected, selectSlide, gotoLine, templateName,
    undoDeck, redoDeck, canUndo, canRedo, handleEditorChange, applyMasterBytes, applyMasterBytesWithRepair, applyMasterBytesAsRemake, applyMasterBytesAsAugmented, applyMasterBytesAsAdjusted,
    handleOpen, handleSave, handleGenerate, handleExportHtml, handleExportPdf, handleExportPng, handleSaveProject, handleOpenProject, handleOpenAny, handleOpenProjectFile, hasContent,
    handleLlmImport, handleStartEditing, handleEnterImport, handleCancelInitialize,
    handleStructureManuscript, handleSlideUpdate, handleDiagramChange, handleInsertImage, handleImageRectChange, handleApplySlide, previewSlideEdit, deckHint,
    handleAddSlide, handleDeleteSlide, handleDuplicateSlide, handleMoveSlide,
    handleGenerateToc, handleRegenerateStaticToc,
    diagnostics, handleFixIssue, handleVisualizeSlide, currentSlideMd, currentSlideFields, currentSlideData,
    handleSlideMdChange, currentSlide, currentLayoutName, currentLayout, layoutSuggestions, handleCursorLine, handleSlideClick,
    catalog, setDeck, docs, activeId, openDoc, switchDoc, closeDoc, linkHostDoc, setHostDocTemplate, editLockedRef, collabRef,
  } = useDeckController();
  const { t } = useTranslation();
  // 表示用の materialize 済み deck（#275）: 左サムネイル一覧（SlideList）と右プレビュー（SlidePreview）
  // が同じ内容を描くよう、ここで1回だけ materializeDerivedSlides を通して両ペインへ渡す。materialize
  // は 1:1 変換（枚数不変）なので activeSlide/selected の index はそのまま使い回せる。編集エディタ
  // （SlideEditor/SlideMarkdownEditor）は <!-- toc --> マーカーを編集するため生の deck のまま。
  const displayDeck = useMemo(() => (deck ? materializeDerivedSlides(deck, catalog) : deck), [deck, catalog]);
  const { show: showUpdateBanner, latestVersion, dismiss: dismissUpdateBanner } = useUpdateBanner();

  // Master registry (Slice 1a): the global set of slide masters the draft can pick from (bundled
  // sample + any imported this session). Selecting/importing applies it to the active doc (gated).
  const { masters, importMaster: registerMaster, getBytes: getMasterBytes, removeMaster } = useMasterRegistry();
  const [masterId, setMasterId] = useState(BUILTIN_MASTER.id);
  // Intake transparency: `busy` drives the live progress bar during an import/remake; `result` is the
  // last completed intake. The summary bar is dismissable (`dismissed`) yet the result persists so the
  // MasterPicker ⓘ can re-show it. A new intake un-dismisses.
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
    if (r.ok) setMasterId(id);
  }, [masters, getMasterBytes, applyMasterBytes]);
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
      const entry = registerMaster(picked.name, r.repairedBytes ?? picked.bytes);
      setMasterId(entry.id);
      if (r.summary) showIntake({ mode: "import", name: picked.name.replace(/\.pptx$/i, ""), summary: r.summary, ts: Date.now() });
    } finally {
      setIntakeBusy(null);
    }
  }, [intakeBusy, registerMaster, applyMasterBytesWithRepair, showIntake, t]);
  const handleImportMaster = useCallback(async () => { if (!intakeBusy) await importPicked(await pickBinaryFile(["pptx"], "PowerPoint")); }, [intakeBusy, importPicked]);
  // Re-make（第2の口）: .pptx を取り込むが、フォント・配色・背景だけ受け継いで SlideCraft 自前の
  // レイアウトで作り直す。生成された canonical テンプレの bytes をレジストリに登録する。
  const handleRemakeMaster = useCallback(async () => {
    if (intakeBusy) return;
    const picked = await pickBinaryFile(["pptx"], "PowerPoint");
    if (!picked) return;
    setIntakeBusy({ mode: "remake", phase: { phase: "composing" } });
    try {
      const r = await applyMasterBytesAsRemake(picked.bytes, picked.name);
      if (!r.ok || !r.remadeBytes) return;
      const entry = registerMaster(picked.name.replace(/\.pptx$/i, "") + t("app.remakeSuffix"), r.remadeBytes);
      setMasterId(entry.id);
      if (r.summary) showIntake({ mode: "remake", name: picked.name.replace(/\.pptx$/i, ""), summary: r.summary, ts: Date.now() });
    } finally {
      setIntakeBusy(null);
    }
  }, [intakeBusy, registerMaster, applyMasterBytesAsRemake, showIntake, t]);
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
      setMasterId(registerMaster(name + t("app.augmentSuffix"), r.augmentedBytes).id);
      if (r.summary) showIntake({ mode: "augment", name, summary: r.summary, ts: Date.now() });
    } finally {
      setIntakeBusy(null);
    }
  }, [intakeBusy, templateData, templateName, applyMasterBytesAsAugmented, registerMaster, showIntake, setEditNotice, t]);
  // テンプレ調整（#570 段 2）: 今のマスター＋レシピ → 派生をプレビューに即反映し、適用で「（調整）」として登録。
  const adjust = useTemplateAdjust({
    masters, masterId, getMasterBytes, registerMaster, setMasterId, deck,
    applySource: applyMasterBytes, applyAdjusted: applyMasterBytesAsAdjusted, restoreDeck: (d) => setDeck(d, "silent"),
  });
  // 新規テンプレ作成（テーマ2 S4）: スペック → template-writer で生成 → 通常のゲート経由で適用＋登録。
  const [showTemplateCreator, setShowTemplateCreator] = useState(false);
  const handleCreateTemplate = useCallback(async (spec: TemplateSpec) => {
    const bytes = await writeTemplate(spec);
    const r = await applyMasterBytes(bytes, spec.name);
    if (r.ok) {
      const entry = registerMaster(spec.name, bytes);
      setMasterId(entry.id);
    }
    setShowTemplateCreator(false);
  }, [registerMaster, applyMasterBytes]);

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
  // Transient toast (2.8s). Declared here (before handlers that call it) so the AI Re-make handler and
  // the collab bridge below can both depend on `notify` without a temporal-dead-zone reference.
  const [toast, setToast] = useState<{ message: string; ts: number; connected?: boolean } | undefined>(undefined);
  const notify = useCallback((message: string) => setToast({ message, ts: Date.now() }), []);
  // Startup: load the default built-in through the registry (#117) — once (StrictMode-guarded), and
  // never silent: a fetch/gate failure surfaces as a toast instead of a blank template-less preview.
  const startupLoadRef = useRef(false);
  useEffect(() => {
    if (startupLoadRef.current) return;
    startupLoadRef.current = true;
    void loadDefaultMaster({ getBytes: getMasterBytes, apply: applyMasterBytes, notify });
  }, [getMasterBytes, applyMasterBytes, notify]);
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

  // P2.4 collaboration: the GUI hosts a local MCP sidecar; an upstream AI connects and its edits
  // mirror into the active deck live. A freshly adopted/seeded doc is applied 'silent' (replace the
  // view, no undo step — so seeding the user's own deck never clobbers it); subsequent AI edits are
  // 'commit' (undoable). Desktop-only.
  // #407: follow the AI's edits (jump to + flash the changed slides); a user setting in the 協働 panel.
  const follow = useFollowAi((i) => { setActiveSlide(i); setSelected(new Set([i])); });
  // #774: useCollabTabs (below) needs the collab hook, and the collab hook's applyDeck needs it back → the latest handler via a ref.
  const hostDeckAppliedRef = useRef<(docId: string, isInitial: boolean) => void>(() => {});
  const collab = useCollab({
    onFollow: follow.onFollow,
    applyDeck: (d, isInitial, docId) => {
      setDeck(d, isInitial ? "silent" : "commit");
      hostDeckAppliedRef.current(docId, isInitial); // #774: an adopted host doc → link the tab showing it (stays locked)
    },
    deck, templateData, templateName, masters, getMasterBytes, // seeded (deck + master registry) when an allowed AI arrives (#727)
    onSeedDoc: (docId) => linkHostDoc(activeId, docId), // the tab active at that moment mirrors the seed's host doc
    applyHostTemplate: setHostDocTemplate, // #616: an AI template swap reaches the tab mirroring that host doc
    // Mode (b): an AI-created deck opens as a BACKGROUND tab (no view switch). Unbundle the full
    // .scft (deck + template) so the new tab renders with its OWN master, not the current one.
    onNewHostDoc: async (docId, title, dataBase64) => {
      try {
        const bytes = Uint8Array.from(atob(dataBase64), (c) => c.charCodeAt(0));
        const { deck: d, template, meta } = await openProject(bytes);
        openDoc({ deck: d, templateData: template, templateName: meta.templateName ?? title, title: title || "AI", hostDocId: docId, activate: false });
      } catch {
        /* couldn't materialize the tab — the doc still lives host-side; a reconnect can retry */
      }
    },
  });

  // The ONE place editLocked is computed; ref-gated handlers, button disables, and UI locks all
  // derive from it so they can never diverge again. Synced into the ref read by useDeckController.
  const collaborating = collabEditLocked(collab); // #727: an allowed AI is calling — not merely "the host runs"
  // #774: the lock is per tab — only the tab mirroring a host doc (the deck shared with the AI); local tabs stay editable.
  const collabTabs = useCollabTabs({ collaborating, seedPending: collab.seedPending, docs, activeId, closeDoc, linkHostDoc,
    setActiveHostDoc: collab.setActiveHostDoc, notify, activeSlide, selected, reportFocus: collab.reportFocus }); // #847: "this slide" for the AI
  const editLocked = collabTabs.locked;
  // ADR-0042 D2-D4 / #862: read once here — the ✨ AI panel and the thumbnail badges show the same lists.
  const aiLists = useAiHostLists(collab.callHost, collabTabs.activeHostDocId, collab.status === "connected", deck);
  const slideMemos = useMemo(() => memoBadges(aiLists.memos), [aiLists.memos]);
  useEffect(() => { hostDeckAppliedRef.current = collabTabs.onHostDeckApplied; }, [collabTabs.onHostDeckApplied]);
  const pendingApprovals = collab.approvals?.pending.length ?? 0; // #689: the band, the dialog and the 協働 status line
  // 📝 原稿 gate — shared by the toolbar button and the AI dock's no-slide hint (#690) so they never diverge.
  const draftGate = adjust.session ? "busy" : editLocked ? "newTab" : undefined; // #774: locked → the draft opens a new tab

  // P2.5 collaboration bridge: while connected, per-slide edits and Undo/Redo are routed to the host
  // (single truth); stale/empty results surface a never-silent toast (via `notify`, declared above).
  const collabBridge = useMemo(
    () =>
      editLocked
        ? { sendSlideMarkdown: collab.sendSlideMarkdown, serverUndo: collab.serverUndo, serverRedo: collab.serverRedo, notify }
        : null,
    [editLocked, collab.sendSlideMarkdown, collab.serverUndo, collab.serverRedo, notify],
  );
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
    const t = setTimeout(() => setToast(undefined), 2800);
    return () => clearTimeout(t);
  }, [toast]);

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

  // While the Initialize modal is open, make the background non-interactive so Tab /
  // clicks can't reach the (visually obscured) Edit surface behind the dimmer.
  const bgInert = subMode === "import" ? true : undefined;

  return (
    <>
      <div className="flex items-stretch bg-surface border-b border-accent/30" inert={bgInert}>
        <Toolbar
          onSave={handleSave}
          onGenerate={handleGenerate}
          onExportHtml={handleExportHtml} onExportPdf={handleExportPdf} onExportPng={handleExportPng}
          onSaveProject={handleSaveProject}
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
          master={
            // #612: every template operation lives in this master menu (the Draft modal shows a reduced one).
            <MasterPicker
              masters={masters}
              activeId={masterId}
              onSelect={handleSelectMaster}
              onImport={handleImportMaster}
              onRemake={handleRemakeMaster}
              onAdjust={() => void adjust.start()} onAugment={editLocked || adjust.session ? undefined : handleAugmentMaster} template={templateData}
              onCreate={() => setShowTemplateCreator(true)}
              onShowInfo={intakeResult ? () => setIntakeDismissed(false) : undefined}
              onRemove={handleRemoveMaster}
              disabled={editLocked || !!adjust.session}
            />
          }
        />
      </div>

      {/* #613: ONE notice strip under the toolbar (flow, not overlay) — approval > collab lock (#689) > template adjust >
          intake (progress/result) > update notice (ADR-0021); the others wait behind a "+N" badge. */}
      <NoticeSlot
        approval={{ count: pendingApprovals, unsaved: collab.grantsUnsaved, onDismissUnsaved: collab.dismissGrantsUnsaved }} collabLock={editLocked ? { onStop: collab.stop } : null}
        update={showUpdateBanner && latestVersion ? { latestVersion, onDismiss: dismissUpdateBanner } : null}
        intake={{ busy: intakeBusy, result: intakeDismissed ? null : intakeResult, onDismiss: () => setIntakeDismissed(true),
          template: templateData, unbound: diagnostics.filter((d) => d.id === "unbound-content"), augmentHint: !editLocked && !adjust.session }}
        adjust={adjust.session ? { session: adjust.session, busy: adjust.busy, onPreview: adjust.preview,
          onApply: (r) => void adjust.apply(r), onCancel: () => void adjust.cancel() } : null}
      />

      {/* ── Edit (home): the visual editing surface is always the main; deck = truth ── */}
      <div className="flex-1 flex flex-col min-h-0" inert={bgInert}>
        <AiHub open={showAiPanel} onClose={() => { setShowAiPanel(false); setAiRequest(undefined); }} onConnected={handleAiConnected} collab={collab} follow={follow}
          pendingApprovals={pendingApprovals} hostDocId={collabTabs.activeHostDocId} hasDeck={!!deck?.slides.length} activeSlide={activeSlide} selected={selected ?? new Set([activeSlide])}
          lists={aiLists} onJump={(i) => { setActiveSlide(i); setSelected(new Set([i])); }} request={aiRequest}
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
        <DocTabs docs={docs} activeId={activeId} onSwitch={switchDoc} onClose={collabTabs.handleCloseDoc} />
        {/* Non-destructive review, where you work — fix in deck (undoable) */}
        <ReviewBar
          warnIssues={warn(editIssues)}
          tipIssues={tip(editIssues)}
          onJump={(i) => selectSlide(i)}
          onFixDeterministic={(issue) => handleVisualizeSlide(issue.slideIndex)}
          onAiFix={handleAiFix}
          onAugment={editLocked || adjust.session || !templateData ? undefined : () => void handleAugmentMaster(planTemplateAugmentation(templateData))}
        />
        {/* #980: no slides yet → three ways to start instead of three empty panes. */}
        {!deck?.slides.length ? (
          <StartScreen onWithAi={openAiApp} onPaste={handleEnterImport} onOpenFile={() => void handleOpenAny(importPicked)}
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
                <div className="px-3 py-1 bg-panel text-xs text-muted border-b border-edge flex items-center justify-between">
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
                        className="w-5 h-5 -my-0.5 flex items-center justify-center rounded text-muted hover:bg-accent hover:text-on-accent text-sm leading-none"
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
              <>
                <div className="px-3 py-1 bg-panel text-xs text-muted border-b border-edge flex items-center justify-between">
                  {/* Show the resolved layout in the title ONLY in Markdown view — the form view's
                      LAYOUT row already shows it (avoid duplicating the layout name). */}
                  <span>{t("panel.slideEditor")}{slideEditView === "markdown" && currentLayoutName ? ` — ${currentLayoutName}` : ""}</span>
                  <div className="flex items-center gap-0.5">
                    <button
                      onClick={() => setSlideEditView("form")}
                      className={`px-2 py-0.5 rounded text-[11px] ${slideEditView === "form" ? "bg-accent text-on-accent" : "bg-field text-muted hover:text-fg"}`}
                    >
                      {t("app.viewForm")}
                    </button>
                    <button
                      onClick={() => setSlideEditView("markdown")}
                      className={`px-2 py-0.5 rounded text-[11px] ${slideEditView === "markdown" ? "bg-accent text-on-accent" : "bg-field text-muted hover:text-fg"}`}
                    >
                      {t("app.viewMarkdown")}
                    </button>
                  </div>
                </div>
                <div className="flex-1 min-h-0 bg-canvas">
                  {!currentSlide ? (
                    <div className="h-full flex items-center justify-center text-faint text-sm">
                      {t("preview.selectSlide")}
                    </div>
                  ) : slideEditView === "markdown" ? (
                    <SlideMarkdownEditor key={activeSlide} md={currentSlideMd ?? ""} onChange={handleSlideMdChange} />
                  ) : (
                    <SlideEditor key={activeSlide} slide={currentSlide} layout={currentLayout} layoutNames={templateData?.layouts.map((l) => l.name)} resolvedLayout={currentLayoutName} suggestions={layoutSuggestions} onChange={(updated) => handleSlideUpdate(activeSlide, updated)} />
                  )}
                </div>
              </>
            }
            right={
              <>
                <div className="px-3 py-1 bg-panel text-xs text-muted border-b border-edge">
                  {t("panel.previewSlide", { n: activeSlide + 1 })}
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

      <TemplateCreator
        isOpen={showTemplateCreator}
        onCancel={() => setShowTemplateCreator(false)}
        onCreate={handleCreateTemplate}
        onProposeSpec={handleProposeTemplateSpec}
        aiReady={ai.connection.ok}
      />

      <CollabApprovalDialog request={collab.approvals?.pending[0] ?? null} waiting={pendingApprovals} onDecide={(id, d) => void collab.decide(id, d)} />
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
          className={`fixed z-[60] px-4 py-2 rounded-lg bg-surface text-sm shadow-2xl ${toast.connected ? "top-[98px] right-4 text-fg pointer-events-none" /* below the notice strip and its 停止 */ : "bottom-4 left-1/2 -translate-x-1/2 border border-accent/50 text-amber-100"}`}
        >
          {toast.connected && <span className="text-ok">✓ </span>}{toast.message}
        </div>
      )}

    </>
  );
}
