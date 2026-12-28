/**
 * useDeckIO — file & PPTX I/O for the deck, split out of useDeckController to keep
 * that file within the 400-line rule (R1). Owns: open a Markdown file, save the
 * Markdown source, and generate + save the .pptx. Template loading stays in the
 * controller (it owns templateData, which most of the app reads).
 */

import { useState, useCallback, useRef } from "react";
import i18n from "../i18n";
import { pickTextFile, pickBinaryFile, runningInTauri, saveBinaryFile, saveTextFile, type PickedBytes } from "../ipc/commands";
import { renderDeckToPptxBytes } from "./deck-export";
import { printHtmlAsPdf, printHtmlAsPngZip } from "../ipc/print-pdf";
import { renderDeckToHtml } from "./deck-html-export";
import type { Transition } from "../engine/html-shell";
import { deckTitle } from "../engine/md-serializer";
import { deckMarkdown, deckMarkdownForTemplate } from "./deck-markdown";
import { openProject, projectTitleFromFileName, PROJECT_EXT } from "../engine/project-io";
import { safeName } from "../shared/file-name";
import { fileStem, projectFileOf, saveProjectFile, stripExt } from "./save-document";
import { tabTitle } from "./tab-title";
import type { DocState } from "./useDocumentStore";
import { readProjectFileBytes } from "../ipc/file-open";
import { TEMPLATE_EXTS, isTemplateFile } from "../shared/template-file";
import type { DeckIR } from "../engine/slide-schema";
import { brokenFigures } from "../engine/diagram-node-shrink";
import { deckHasCharts, type ChartsMode } from "../engine/pptx-native-chart";
import type { TemplateData } from "../engine/template-loader";
import { buildCatalog, type LayoutCatalog } from "../engine/template-catalog";
import { cutTextSlides } from "../engine/cut-text";

interface IODeps {
  mdText: string;
  deck: DeckIR | null;
  templateData: TemplateData | null;
  /** The active doc's catalog (built from templateData) — feeds the deck-level readout (ADR-0030 B). */
  catalog: LayoutCatalog | undefined;
  parseMdText: (text: string, mode?: "commit" | "silent" | "reset") => void;
  setMdText: (s: string) => void;
  setParseError: (e: string | null) => void;
  /** Say something above the preview without hiding it; with a slide, go there. */
  notify: (message: string, slideIndex?: number) => void;
  templateName: string;
  /** Current file path is per-document (lives in the document store). */
  filePath: string | null;
  setFilePath: (n: string | null) => void;
  /** The active doc was written to a file as it stands now (#1033). */
  onSaved: (file?: { filePath: string; title: string }) => void;
  /** Open a .scft project as a NEW document (never destroys the current one). */
  openDoc: (init: { deck: DeckIR | null; templateData?: TemplateData | null; templateName?: string; mdText?: string; filePath?: string | null; title?: string }) => string;
  docs: DocState[];
  activeId: string;
  switchDoc: (id: string) => void;
}

/** "2, 5" — how messages name slides, given their indexes. */
const slideNumbers = (indexes: number[]): string => [...new Set(indexes.map((i) => i + 1))].join(", ");
const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function useDeckIO({ mdText, deck, templateData, catalog, parseMdText, setMdText, setParseError, notify, templateName, filePath, setFilePath, onSaved, openDoc, docs, activeId, switchDoc }: IODeps) {
  const [generating, setGenerating] = useState(false);
  const stamps = useRef(new Map<string, string>()); // project file → the time written in it when we last read or wrote it

  // Open a Markdown file → a brand-new deck (Initialize).
  const handleOpen = useCallback(async () => {
    try {
      const picked = await pickTextFile();
      if (!picked) return;
      setMdText(picked.content);
      parseMdText(picked.content, "reset");
      setFilePath(picked.path ?? picked.name);
    } catch (e) {
      setParseError(i18n.t("deckIo.openFailed", { error: reasonOf(e) })); // the draft dialog is in front: it shows this
    }
  }, [parseMdText, setMdText, setFilePath, setParseError]);

  // What the exports are called: beside the source file, and only its name (never its folders) as the title inside.
  // A deck that has no file yet goes by its first slide's title, as the project does.
  const named = deckTitle(deck);
  const base = filePath ? stripExt(filePath) : safeName(named ?? "") || "slides";
  const title = filePath ? fileStem(filePath) : named ?? "slides";

  // Save Markdown — serialize from the DECK (the source of truth) so visual Edit-mode
  // changes are always included; fall back to mdText only when there's no deck yet.
  const handleSave = useCallback(async () => {
    try {
      if (await saveTextFile(deck ? deckMarkdown(deck, catalog, templateData) : mdText, `${base}.md`)) onSaved();
    } catch (e) {
      notify(i18n.t("deckIo.saveFailed", { error: reasonOf(e) }));
    }
  }, [deck, catalog, templateData, mdText, base, onSaved, notify]);

  // #1093: a figure that is not valid stops the PPTX. Say which slide, and go there.
  const stopForBrokenFigures = useCallback((): boolean => {
    const broken = brokenFigures(deck?.slides ?? []);
    if (broken.length === 0) return false;
    notify(i18n.t("deckIo.figureStopsExport", { slides: slideNumbers(broken.map((b) => b.slideIndex)), format: "PPTX", reason: broken[0].reason }), broken[0].slideIndex);
    return true;
  }, [deck, notify]);

  // Once the PDF / PNG / HTML is written: what is not in it (figures that are not valid, text past the bottom of the
  // page), in one message, and go to the first such slide.
  const reportLeftOut = useCallback((format: "PDF" | "PNG" | "HTML") => {
    if (!deck || !templateData) return;
    const broken = brokenFigures(deck.slides);
    const cut = cutTextSlides(deck, templateData, catalog ?? buildCatalog(templateData));
    const said: string[] = [];
    if (broken.length) said.push(i18n.t("deckIo.figureLeftOut", { slides: slideNumbers(broken.map((b) => b.slideIndex)), format, reason: broken[0].reason }));
    if (cut.length) said.push(i18n.t("deckIo.textCutOff", { slides: slideNumbers(cut), format }));
    if (said.length) notify(said.join("\n"), Math.min(...broken.map((b) => b.slideIndex), ...cut));
  }, [deck, templateData, catalog, notify]);

  // Generate + save the .pptx (mermaid pre-render + WYSIWYG rasterise in deck-export.ts).
  const handleGenerate = useCallback(async (charts?: ChartsMode) => {
    if (!deck || !templateData || stopForBrokenFigures()) return;
    setGenerating(true);
    try {
      const bytes = await renderDeckToPptxBytes(deck, templateData, charts);
      await saveBinaryFile(bytes, `${base}.pptx`, ["pptx"], "PowerPoint");
    } catch (e) {
      notify(i18n.t("deckIo.pptxFailed", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setGenerating(false);
    }
  }, [deck, templateData, base, notify, stopForBrokenFigures]);

  const hasCharts = useCallback(() => !!deck && deckHasCharts(deck), [deck]);

  // Export a self-contained standalone HTML presentation (docs/design/html-output.md).
  // Reuses the SAME SlideCard the preview mounts (SSR), so the .html matches the deck 1:1.
  const handleExportHtml = useCallback(async (transition?: Transition) => {
    if (!deck || !templateData) return;
    try {
      const html = await renderDeckToHtml(deck, templateData, { title, transition });
      if (await saveTextFile(html, `${base}.html`, ["html"], "HTML")) reportLeftOut("HTML");
    } catch (e) {
      notify(i18n.t("deckIo.htmlFailed", { error: reasonOf(e) }));
    }
  }, [deck, templateData, base, title, notify, reportLeftOut]);

  // Export a PDF: the 🌐 HTML document (its print CSS = one slide per page), printed by the user's own Chrome/Edge.
  const handleExportPdf = useCallback(async () => {
    if (!deck || !templateData) return;
    setGenerating(true);
    try {
      const result = await printHtmlAsPdf(await renderDeckToHtml(deck, templateData, { title }));
      if (result.kind === "file") {
        if (await saveBinaryFile(result.bytes, `${base}.pdf`, ["pdf"], "PDF")) reportLeftOut("PDF");
      } else if (result.kind === "noBrowser") notify(i18n.t("deckIo.pdfNoBrowser"));
    } catch (e) {
      notify(i18n.t("deckIo.pdfFailed", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setGenerating(false);
    }
  }, [deck, templateData, base, title, notify, reportLeftOut]);

  // Export every slide as a PNG (one ZIP): the same document and browser as the PDF, photographed slide by slide.
  const handleExportPng = useCallback(async () => {
    if (!deck || !templateData) return;
    setGenerating(true);
    try {
      const result = await printHtmlAsPngZip(await renderDeckToHtml(deck, templateData, { title }));
      if (result.kind === "file") {
        if (await saveBinaryFile(result.bytes, `${base}.zip`, ["zip"], "ZIP")) reportLeftOut("PNG");
      } else notify(i18n.t("deckIo.pngNoBrowser"));
    } catch (e) {
      notify(i18n.t("deckIo.pngFailed", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setGenerating(false);
    }
  }, [deck, templateData, base, title, notify, reportLeftOut]);

  // Save the PROJECT — deck + template in one self-contained .scft (reopen losslessly).
  // It goes back to the file it came from; `askWhere` = "save as". Resolves with the file's name once it is written.
  const saveProject = useCallback(async (askWhere: boolean): Promise<string | undefined> => {
    if (!deck || !templateData) return;
    const doc = docs.find((d) => d.id === activeId);
    try {
      const file = await saveProjectFile({ deck, templateData, templateName, filePath, title: doc ? tabTitle(doc) : "" }, askWhere);
      if (!file) return;
      stamps.current.set(file.path, file.savedAt);
      onSaved({ filePath: file.path, title: projectTitleFromFileName(file.path) });
      return `${fileStem(file.path)}.${PROJECT_EXT}`;
    } catch (e) {
      notify(i18n.t("deckIo.saveFailed", { error: reasonOf(e) }));
    }
  }, [deck, templateData, templateName, filePath, docs, activeId, onSaved, notify]);
  const handleSaveProject = useCallback(() => saveProject(false), [saveProject]);
  const saveAs = useCallback(() => saveProject(true), [saveProject]);

  // Unbundle .scft bytes → a NEW background-agnostic document (a tab), preserving the current one.
  // Shared by the picker (handleOpenProject) and the OS file-association launch path
  // (handleOpenProjectFile), so both name the tab and sync the Markdown view identically.
  const openProjectBytes = useCallback(async (bytes: Uint8Array, name: string) => {
    try {
      const { deck: openedDeck, template, meta } = await openProject(bytes);
      // The same file, unchanged since that tab read or wrote it: go to the tab instead of a second copy of it.
      const known = projectFileOf(name) && meta.savedAt && stamps.current.get(name) === meta.savedAt ? docs.find((d) => d.filePath === name) : undefined;
      if (known) return switchDoc(known.id);
      stamps.current.set(name, meta.savedAt);
      openDoc({
        deck: openedDeck,
        templateData: template,
        templateName: meta.templateName ?? "",
        // Keep the Markdown view in sync — bound to the OPENED project's own template (the active
        // doc's catalog belongs to a different template, so it must not serialize this deck).
        mdText: deckMarkdownForTemplate(openedDeck, template),
        filePath: name,
        title: projectTitleFromFileName(name),
      });
    } catch (e) {
      notify(i18n.t("deckIo.projectOpenFailed", { error: reasonOf(e) }));
    }
  }, [openDoc, docs, switchDoc, notify]);

  // Open a .scft as a NEW document (a tab) via the file picker.
  const handleOpenProject = useCallback(async () => {
    try {
      const picked = await pickBinaryFile([PROJECT_EXT], "SlideCraft Project");
      if (picked) await openProjectBytes(picked.bytes, picked.path ?? picked.name);
    } catch (e) {
      notify(i18n.t("deckIo.projectOpenFailed", { error: reasonOf(e) }));
    }
  }, [openProjectBytes, notify]);

  // #980 (start screen): one picker for both kinds — a project opens as usual, a .pptx / .potx goes to the template import.
  const handleOpenAny = useCallback(async (onTemplate: (picked: PickedBytes) => Promise<void>) => {
    const picked = await pickBinaryFile([PROJECT_EXT, ...TEMPLATE_EXTS], "SlideCraft / PowerPoint");
    if (!picked) return;
    if (isTemplateFile(picked.name)) await onTemplate(picked);
    else await openProjectBytes(picked.bytes, picked.path ?? picked.name);
  }, [openProjectBytes]);

  // Open a .scft handed to us by the OS (double-click / "open with") at a concrete path.
  // The launch path was granted to the fs scope by the Rust side, so readFile is allowed.
  const handleOpenProjectFile = useCallback(async (path: string) => {
    try {
      await openProjectBytes(await readProjectFileBytes(path), path);
    } catch (e) {
      notify(i18n.t("deckIo.projectOpenFailed", { error: reasonOf(e) }));
    }
  }, [openProjectBytes, notify]);

  return { generating, handleOpen, handleSave, handleGenerate, hasCharts, handleExportHtml, handleExportPdf, handleExportPng: runningInTauri() ? handleExportPng : undefined, handleSaveProject, handleSaveProjectAs: projectFileOf(filePath) ? saveAs : undefined, handleOpenProject, handleOpenAny, handleOpenProjectFile };
}
