/**
 * useDeckIO — file & PPTX I/O for the deck, split out of useDeckController to keep
 * that file within the 400-line rule (R1). Owns: open a Markdown file, save the
 * Markdown source, and generate + save the .pptx. Template loading stays in the
 * controller (it owns templateData, which most of the app reads).
 */

import { useState, useCallback } from "react";
import i18n from "../i18n";
import { pickTextFile, pickBinaryFile, runningInTauri, saveBinaryFile, saveTextFile, type PickedBytes } from "../ipc/commands";
import { renderDeckToPptxBytes } from "./deck-export";
import { printHtmlAsPdf, printHtmlAsPngZip } from "../ipc/print-pdf";
import { renderDeckToHtml } from "./deck-html-export";
import type { Transition } from "../engine/html-shell";
import { deckMarkdown, deckMarkdownForTemplate } from "./deck-markdown";
import { openProject, projectTitleFromFileName, PROJECT_EXT } from "../engine/project-io";
import { saveProjectFile } from "./save-document";
import { readProjectFileBytes } from "../ipc/file-open";
import { TEMPLATE_EXTS, isTemplateFile } from "../shared/template-file";
import type { DeckIR } from "../engine/slide-schema";
import { brokenFigures } from "../engine/diagram-node-shrink";
import { deckHasCharts, type ChartsMode } from "../engine/pptx-native-chart";
import type { TemplateData } from "../engine/template-loader";
import type { LayoutCatalog } from "../engine/template-catalog";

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
  onSaved: () => void;
  /** Open a .scft project as a NEW document (never destroys the current one). */
  openDoc: (init: { deck: DeckIR | null; templateData?: TemplateData | null; templateName?: string; mdText?: string; filePath?: string | null; title?: string }) => string;
}

export function useDeckIO({ mdText, deck, templateData, catalog, parseMdText, setMdText, setParseError, notify, templateName, filePath, setFilePath, onSaved, openDoc }: IODeps) {
  const [generating, setGenerating] = useState(false);

  // Open a Markdown file → a brand-new deck (Initialize).
  const handleOpen = useCallback(async () => {
    const picked = await pickTextFile();
    if (!picked) return;
    setMdText(picked.content);
    parseMdText(picked.content, "reset");
    setFilePath(picked.name);
  }, [parseMdText, setMdText, setFilePath]);

  // Save Markdown — serialize from the DECK (the source of truth) so visual Edit-mode
  // changes are always included; fall back to mdText only when there's no deck yet.
  const handleSave = useCallback(async () => {
    if (await saveTextFile(deck ? deckMarkdown(deck, catalog, templateData) : mdText, filePath ?? "slidecraft.md")) onSaved();
  }, [deck, catalog, templateData, mdText, filePath, onSaved]);

  // #1093: a figure that is not valid is left out of the file (PDF / PNG / HTML) or stops it (PPTX). Say which slide, and go there.
  const reportBrokenFigures = useCallback((format: "PPTX" | "PDF" | "PNG" | "HTML"): boolean => {
    const broken = brokenFigures(deck?.slides ?? []);
    if (broken.length === 0) return false;
    const slides = [...new Set(broken.map((b) => b.slideIndex + 1))].join(", ");
    notify(i18n.t(format === "PPTX" ? "deckIo.figureStopsExport" : "deckIo.figureLeftOut", { slides, format, reason: broken[0].reason }), broken[0].slideIndex);
    return true;
  }, [deck, notify]);

  // Generate + save the .pptx (mermaid pre-render + WYSIWYG rasterise in deck-export.ts).
  const handleGenerate = useCallback(async (charts?: ChartsMode) => {
    if (!deck || !templateData || reportBrokenFigures("PPTX")) return;
    setGenerating(true);
    try {
      const base = (filePath ?? "slides").replace(/\.[^./\\]+$/, "");
      const bytes = await renderDeckToPptxBytes(deck, templateData, charts);
      await saveBinaryFile(bytes, `${base}.pptx`, ["pptx"], "PowerPoint");
    } catch (e) {
      notify(i18n.t("deckIo.pptxFailed", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setGenerating(false);
    }
  }, [deck, templateData, filePath, notify, reportBrokenFigures]);

  const hasCharts = useCallback(() => !!deck && deckHasCharts(deck), [deck]);

  // Export a self-contained standalone HTML presentation (docs/design/html-output.md).
  // Reuses the SAME SlideCard the preview mounts (SSR), so the .html matches the deck 1:1.
  const handleExportHtml = useCallback(async (transition?: Transition) => {
    if (!deck || !templateData) return;
    const base = (filePath ?? "slides").replace(/\.[^./\\]+$/, "");
    const html = await renderDeckToHtml(deck, templateData, { title: base, transition });
    if (await saveTextFile(html, `${base}.html`, ["html"], "HTML")) reportBrokenFigures("HTML");
  }, [deck, templateData, filePath, reportBrokenFigures]);

  // Export a PDF: the 🌐 HTML document (its print CSS = one slide per page), printed by the user's own Chrome/Edge.
  const handleExportPdf = useCallback(async () => {
    if (!deck || !templateData) return;
    setGenerating(true);
    try {
      const base = (filePath ?? "slides").replace(/\.[^./\\]+$/, "");
      const result = await printHtmlAsPdf(await renderDeckToHtml(deck, templateData, { title: base }));
      if (result.kind === "file") {
        if (await saveBinaryFile(result.bytes, `${base}.pdf`, ["pdf"], "PDF")) reportBrokenFigures("PDF");
      } else if (result.kind === "noBrowser") notify(i18n.t("deckIo.pdfNoBrowser"));
    } catch (e) {
      notify(i18n.t("deckIo.pdfFailed", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setGenerating(false);
    }
  }, [deck, templateData, filePath, notify, reportBrokenFigures]);

  // Export every slide as a PNG (one ZIP): the same document and browser as the PDF, photographed slide by slide.
  const handleExportPng = useCallback(async () => {
    if (!deck || !templateData) return;
    setGenerating(true);
    try {
      const base = (filePath ?? "slides").replace(/\.[^./\\]+$/, "");
      const result = await printHtmlAsPngZip(await renderDeckToHtml(deck, templateData, { title: base }));
      if (result.kind === "file") {
        if (await saveBinaryFile(result.bytes, `${base}.zip`, ["zip"], "ZIP")) reportBrokenFigures("PNG");
      } else notify(i18n.t("deckIo.pngNoBrowser"));
    } catch (e) {
      notify(i18n.t("deckIo.pngFailed", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setGenerating(false);
    }
  }, [deck, templateData, filePath, notify, reportBrokenFigures]);

  // Save the PROJECT — deck + template in one self-contained .scft (reopen losslessly).
  const handleSaveProject = useCallback(async () => {
    if (!deck || !templateData) return;
    if (await saveProjectFile(deck, templateData, templateName, filePath)) onSaved();
  }, [deck, templateData, templateName, filePath, onSaved]);

  // Unbundle .scft bytes → a NEW background-agnostic document (a tab), preserving the current one.
  // Shared by the picker (handleOpenProject) and the OS file-association launch path
  // (handleOpenProjectFile), so both name the tab and sync the Markdown view identically.
  const openProjectBytes = useCallback(async (bytes: Uint8Array, name: string) => {
    try {
      const { deck: openedDeck, template, meta } = await openProject(bytes);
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
      setParseError(i18n.t("deckIo.projectOpenFailed", { error: e instanceof Error ? e.message : String(e) }));
    }
  }, [openDoc, setParseError]);

  // Open a .scft as a NEW document (a tab) via the file picker.
  const handleOpenProject = useCallback(async () => {
    const picked = await pickBinaryFile([PROJECT_EXT], "SlideCraft Project");
    if (picked) await openProjectBytes(picked.bytes, picked.name);
  }, [openProjectBytes]);

  // #980 (start screen): one picker for both kinds — a project opens as usual, a .pptx / .potx goes to the template import.
  const handleOpenAny = useCallback(async (onTemplate: (picked: PickedBytes) => Promise<void>) => {
    const picked = await pickBinaryFile([PROJECT_EXT, ...TEMPLATE_EXTS], "SlideCraft / PowerPoint");
    if (!picked) return;
    if (isTemplateFile(picked.name)) await onTemplate(picked);
    else await openProjectBytes(picked.bytes, picked.name);
  }, [openProjectBytes]);

  // Open a .scft handed to us by the OS (double-click / "open with") at a concrete path.
  // The launch path was granted to the fs scope by the Rust side, so readFile is allowed.
  const handleOpenProjectFile = useCallback(async (path: string) => {
    try {
      await openProjectBytes(await readProjectFileBytes(path), path);
    } catch (e) {
      setParseError(i18n.t("deckIo.projectOpenFailed", { error: e instanceof Error ? e.message : String(e) }));
    }
  }, [openProjectBytes, setParseError]);

  return { generating, handleOpen, handleSave, handleGenerate, hasCharts, handleExportHtml, handleExportPdf, handleExportPng: runningInTauri() ? handleExportPng : undefined, handleSaveProject, handleOpenProject, handleOpenAny, handleOpenProjectFile };
}
