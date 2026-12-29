/**
 * useDocumentStore — the multi-document State core (P0 of the AI-integration arch).
 *
 * Holds a COLLECTION of documents (`docs[]` + `activeId`) instead of one in-memory
 * deck. Each document owns its full per-doc state INCLUDING its own undo/redo history,
 * so opening a second project no longer destroys the first and undo no longer bleeds
 * across documents. useDeckController binds to the ACTIVE document and re-exposes the
 * exact same flat API it always had — downstream UI is untouched (deck = the single
 * source of truth for the active document).
 *
 * Undo semantics are NOT duplicated: each doc's history runs through historyReducer
 * (the same pure reducer that powers useHistoryState).
 *
 * Pure-ish: the reducer (documentReducer) is pure and unit-tested directly; the hook is
 * the thin React binding. No DOM/Tauri here.
 */
import { useReducer, useCallback, useMemo } from "react";
import {
  historyReducer,
  type HState,
  type HAction,
  type HistoryMode,
} from "../shared/history-core";
import type { DeckIR } from "../engine/slide-schema";
import type { TemplateData } from "../engine/template-loader";

export type MarkdownSubMode = "import" | "edit";

const COALESCE_MS = 600; // match useHistoryState's default typing-coalesce window

/** The deck + template as last written to (or read from) a file — unsaved.ts compares the current ones with it (#1033). */
export interface SavedMark {
  deck: DeckIR | null;
  templateData: TemplateData | null;
}

/** Everything that belongs to ONE document. templateData is per-doc because a
 *  .scft is self-contained (its own template), so two open projects can use
 *  different templates. */
export interface DocState {
  id: string;
  title: string;
  hostTitle?: string; // collab: the name the host gives a deck the AI made, while it is there and the human gave none (#1303)
  history: HState<DeckIR | null>;
  mdText: string;
  templateData: TemplateData | null;
  templateName: string;
  masterId?: string; // the entry of the template list it came from; undefined = the document's own (a .scft, the AI's change)
  parseError: string | null;
  activeSlide: number;
  selected: Set<number>;
  gotoLine?: { line: number; ts: number };
  subMode: MarkdownSubMode;
  filePath: string | null;
  hostDocId?: string; // collab: the host DocRegistry doc this tab mirrors (undefined = local-only)
  // Initialize (Import) snapshot: the deck as it stood when THIS doc's Initialize modal opened.
  // Per-doc (#160) — subMode is per-doc too, so a shared single ref let a cross-doc switch cancel
  // into the WRONG doc's snapshot (silent, undo-proof deck replacement). null = no open snapshot.
  initSnapshot: DeckIR | null;
  saved: SavedMark | null; // null = never saved
}

/** The template side of a document. */
export type TemplateState = Pick<DocState, "templateData" | "templateName" | "masterId">;

/** What a tab holds of a document (collab: the content the host hands back when sharing ends). */
export interface SharedContent {
  deck: DeckIR;
  template: TemplateData;
  templateName: string;
  /** Nobody changed the template on the host → the tab keeps its own object (unsaved.ts compares by identity, #1033). */
  sameTemplate?: boolean;
  /** The AI app saved the document in this state (#1033). */
  savedDeck?: DeckIR;
}

/** Nothing in it yet and nothing being typed → a document that is opened, or that the AI made (#1034), takes this tab. */
export const isBlank = (d: DocState): boolean =>
  d.hostDocId === undefined && !d.history.present && !d.history.past.length && !d.mdText.trim() && d.subMode === "edit";

/** The tab goes on as a local document. An AI change it had not shown yet becomes one undo step. */
export function released(d: DocState, c: SharedContent | undefined): DocState {
  if (!c) return { ...d, hostDocId: undefined, hostTitle: undefined }; // the host is gone → it keeps what it shows
  const same = JSON.stringify(c.deck) === JSON.stringify(d.history.present);
  const history = same ? d.history : historyReducer(d.history, { type: "set", next: c.deck, mode: "commit", ts: 0, coalesceMs: 0 });
  const templateData = c.sameTemplate && d.templateData ? d.templateData : c.template;
  const masterId = templateData === d.templateData ? d.masterId : undefined;
  const saved = c.savedDeck ? { deck: c.savedDeck, templateData } : d.saved;
  return { ...d, history, templateData, templateName: c.templateName || d.templateName, masterId, hostDocId: undefined, hostTitle: undefined, saved };
}

export interface Store {
  docs: DocState[];
  activeId: string;
}

type Action =
  | { type: "history"; action: HAction<DeckIR | null> }
  | { type: "patchActiveFn"; fn: (d: DocState) => Partial<DocState> }
  | { type: "patchDoc"; id: string; patch: Partial<DocState> } // patch a SPECIFIC doc (race-free, e.g. link hostDocId)
  | { type: "fillTemplate"; patch: Partial<DocState> } // #1085: every doc that has no template yet
  | { type: "restoreTemplate"; id: string; to: TemplateState & { deck: DeckIR | null } } // back to a snapshot, same objects
  | { type: "patchHostDoc"; hostDocId: string; patch: Partial<DocState> } // #616: the tab(s) mirroring a host doc
  | { type: "hostDeck"; hostDocId: string; deck: DeckIR | null; mode: HistoryMode; ts: number } // collab: the host's truth → its tab
  | { type: "hostTitles"; titles: ReadonlyMap<string, string> } // collab: the names on the host, by its docId
  | { type: "hostDoc"; doc: DocState } // collab: a deck the AI made
  | { type: "releaseHostDoc"; hostDocId?: string; content?: SharedContent } // #1012: no longer shared (no id = every doc: the host is gone)
  | { type: "newDoc"; doc: DocState; activate: boolean }
  | { type: "switchDoc"; id: string }
  | { type: "closeDoc"; id: string; blank: DocState }; // blank = what is there once the last document is closed

let seq = 0;
function newId(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `doc-${++seq}`;
}

/** Build a document with sane defaults; callers override what they know. */
export function makeDoc(init: Partial<DocState> = {}): DocState {
  return {
    id: init.id ?? newId(),
    title: init.title ?? "Untitled",
    hostTitle: init.hostTitle,
    history: init.history ?? { past: [], present: null, future: [], lastTs: 0 },
    mdText: init.mdText ?? "",
    templateData: init.templateData ?? null,
    templateName: init.templateName ?? "",
    masterId: init.masterId,
    parseError: init.parseError ?? null,
    activeSlide: init.activeSlide ?? 0,
    selected: init.selected ?? new Set([0]),
    gotoLine: init.gotoLine,
    subMode: init.subMode ?? "edit",
    filePath: init.filePath ?? null,
    hostDocId: init.hostDocId,
    initSnapshot: init.initSnapshot ?? null,
    saved: init.saved ?? null,
  };
}

function mapActive(s: Store, fn: (d: DocState) => DocState): Store {
  return { ...s, docs: s.docs.map((d) => (d.id === s.activeId ? fn(d) : d)) };
}

export function documentReducer(s: Store, a: Action): Store {
  switch (a.type) {
    case "history":
      return mapActive(s, (d) => ({ ...d, history: historyReducer(d.history, a.action) }));
    case "patchActiveFn":
      return mapActive(s, (d) => ({ ...d, ...a.fn(d) }));
    case "patchDoc":
      return { ...s, docs: s.docs.map((d) => (d.id === a.id ? { ...d, ...a.patch } : d)) };
    case "fillTemplate":
      return { ...s, docs: s.docs.map((d) => (!d.templateData ? { ...d, ...a.patch } : d)) };
    case "restoreTemplate": {
      const { deck, ...template } = a.to;
      const back = (d: DocState): DocState => ({ ...d, ...template, history: d.history.present === deck ? d.history : historyReducer(d.history, { type: "set", next: deck, mode: "silent", ts: 0, coalesceMs: 0 }) });
      return { ...s, docs: s.docs.map((d) => (d.id === a.id ? back(d) : d)) };
    }
    case "patchHostDoc":
      return s.docs.some((d) => d.hostDocId === a.hostDocId) ? { ...s, docs: s.docs.map((d) => (d.hostDocId === a.hostDocId ? { ...d, ...a.patch } : d)) } : s;
    case "hostDeck":
      return {
        ...s,
        docs: s.docs.map((d) => (d.hostDocId === a.hostDocId ? { ...d, history: historyReducer(d.history, { type: "set", next: a.deck, mode: a.mode, ts: a.ts, coalesceMs: COALESCE_MS }) } : d)),
      };
    case "hostTitles": {
      const now = (d: DocState) => (d.hostTitle !== undefined && d.hostDocId ? a.titles.get(d.hostDocId) : undefined) ?? d.hostTitle;
      return s.docs.some((d) => now(d) !== d.hostTitle) ? { ...s, docs: s.docs.map((d) => ({ ...d, hostTitle: now(d) })) } : s;
    }
    case "hostDoc": {
      const front = s.docs.find((d) => d.id === s.activeId);
      if (!front || !isBlank(front)) return { ...s, docs: [...s.docs, a.doc] }; // in the background: the view does not switch
      return { ...s, docs: s.docs.map((d) => (d === front ? { ...a.doc, id: front.id } : d)) };
    }
    case "releaseHostDoc":
      return { ...s, docs: s.docs.map((d) => (d.hostDocId !== undefined && (a.hostDocId ?? d.hostDocId) === d.hostDocId ? released(d, a.content) : d)) };
    case "newDoc": {
      const front = s.docs.find((d) => d.id === s.activeId);
      const takesFront = a.activate && !!front && isBlank(front) && !isBlank(a.doc);
      const docs = takesFront ? s.docs.map((d) => (d === front ? a.doc : d)) : [...s.docs, a.doc];
      return { docs, activeId: a.activate ? a.doc.id : s.activeId };
    }
    case "switchDoc":
      return s.docs.some((d) => d.id === a.id) ? { ...s, activeId: a.id } : s;
    case "closeDoc": {
      const idx = s.docs.findIndex((d) => d.id === a.id);
      if (idx < 0) return s;
      if (s.docs.length === 1) { // there is always a document: a new empty one, with the template of the one closed
        const { templateData, templateName, masterId } = s.docs[0];
        return { docs: [{ ...a.blank, templateData, templateName, masterId }], activeId: a.blank.id };
      }
      const docs = s.docs.filter((d) => d.id !== a.id);
      const activeId = s.activeId === a.id ? docs[Math.max(0, idx - 1)].id : s.activeId;
      return { docs, activeId };
    }
    default:
      return s;
  }
}

export function useDocumentStore(initialDoc: Partial<DocState> = {}) {
  const [store, dispatch] = useReducer(documentReducer, undefined, () => {
    const doc = makeDoc(initialDoc);
    return { docs: [doc], activeId: doc.id };
  });
  const active = store.docs.find((d) => d.id === store.activeId) ?? store.docs[0];

  // ── deck history (active doc) ──
  const setDeck = useCallback(
    (next: DeckIR | null, mode: HistoryMode = "commit") =>
      dispatch({ type: "history", action: { type: "set", next, mode, ts: Date.now(), coalesceMs: COALESCE_MS } }),
    [],
  );
  const resetDeck = useCallback(
    (next: DeckIR | null) => dispatch({ type: "history", action: { type: "reset", next } }),
    [],
  );
  const undoDeck = useCallback(() => dispatch({ type: "history", action: { type: "undo" } }), []);
  const redoDeck = useCallback(() => dispatch({ type: "history", action: { type: "redo" } }), []);

  // ── per-doc field setters (mirror useState's value|updater signature; stable) ──
  const setters = useMemo(() => {
    const mk =
      <K extends keyof DocState>(key: K) =>
      (v: DocState[K] | ((prev: DocState[K]) => DocState[K])) =>
        dispatch({
          type: "patchActiveFn",
          fn: (d) =>
            ({ [key]: typeof v === "function" ? (v as (p: DocState[K]) => DocState[K])(d[key]) : v }) as Partial<DocState>,
        });
    return {
      setMdText: mk("mdText"),
      setParseError: mk("parseError"),
      setActiveSlide: mk("activeSlide"),
      setSelected: mk("selected"),
      setGotoLine: mk("gotoLine"),
      setSubMode: mk("subMode"),
      setFilePath: mk("filePath"),
      setInitSnapshot: mk("initSnapshot"),
    };
  }, []);

  // ── document collection ops (used from P0.2: open → new doc, tab switching) ──
  const createDoc = useCallback((init: Partial<DocState> = {}) => {
    const doc = makeDoc(init);
    dispatch({ type: "newDoc", doc, activate: true });
    return doc.id;
  }, []);
  /** Open a fully-formed document (e.g. a .scft project) as a NEW active doc —
   *  wraps the deck into a fresh history so it never destroys the current document. */
  const openDoc = useCallback(
    (init: {
      deck: DeckIR | null;
      templateData?: TemplateData | null;
      templateName?: string;
      mdText?: string;
      filePath?: string | null;
      title?: string;
      /** brought back after a crash: it has a file, but that file does not hold this yet */
      unsaved?: boolean;
    }) => {
      const doc = makeDoc({
        history: { past: [], present: init.deck, future: [], lastTs: 0 },
        templateData: init.templateData ?? null,
        templateName: init.templateName ?? "",
        mdText: init.mdText ?? "",
        filePath: init.filePath ?? null,
        title: init.title ?? "Untitled",
        saved: init.filePath && !init.unsaved ? { deck: init.deck, templateData: init.templateData ?? null } : null, // came from a file = saved
      });
      dispatch({ type: "newDoc", doc, activate: true });
      return doc.id;
    },
    [],
  );
  const switchDoc = useCallback((id: string) => dispatch({ type: "switchDoc", id }), []);
  const closeDoc = useCallback((id: string, blankTitle?: string) => dispatch({ type: "closeDoc", id, blank: makeDoc({ title: blankTitle }) }), []);
  /** Link a specific tab to a host doc (collab): race-free (targets by id, not "active"). */
  const linkHostDoc = useCallback((id: string, hostDocId: string) => dispatch({ type: "patchDoc", id, patch: { hostDocId } }), []);
  /** By id: whatever is async belongs to the document it was started for, not to the one in front when it ends. */
  const patchDoc = useCallback((id: string, patch: Partial<DocState>) => dispatch({ type: "patchDoc", id, patch }), []);
  /** The startup template, for every document that has none yet: not one that got another meanwhile (#1085), but also a tab
   *  made with ＋ before it was ready. */
  const fillTemplate = useCallback((patch: Partial<DocState>) => dispatch({ type: "fillTemplate", patch }), []);
  const restoreTemplate = useCallback((id: string, to: TemplateState & { deck: DeckIR | null }) => dispatch({ type: "restoreTemplate", id, to }), []);
  /** By id, not "active": a save is async, and closing asks about background tabs too (#1033). */
  const markSaved = useCallback((id: string, saved: SavedMark, file?: Pick<DocState, "filePath" | "title">) => dispatch({ type: "patchDoc", id, patch: { saved, ...file } }), []);
  /** #616 collab: the host replaced a doc's template (AI augment/adjust_template) → set it on the tab mirroring
   *  that host doc (by hostDocId, not "active" — the user may have switched tabs meanwhile). Not an undo step. */
  const setHostDocTemplate = useCallback(
    (hostDocId: string, templateData: TemplateData, templateName: string) => dispatch({ type: "patchHostDoc", hostDocId, patch: { templateData, templateName, masterId: undefined } }),
    [],
  );
  /** Collab: the host's deck → the tab that shows it (by hostDocId: the tab in front may have changed meanwhile). */
  const setHostDeck = useCallback(
    (hostDocId: string, deck: DeckIR | null, mode: HistoryMode) => dispatch({ type: "hostDeck", hostDocId, deck, mode, ts: Date.now() }),
    [],
  );
  /** Collab: a deck the AI made → a background tab, or the tab in front when that one is still empty. */
  const openHostDoc = useCallback(
    (hostDocId: string, title: string, c: SharedContent) =>
      dispatch({ type: "hostDoc", doc: makeDoc({ history: { past: [], present: c.deck, future: [], lastTs: 0 }, templateData: c.template, templateName: c.templateName, title: "", hostTitle: title, hostDocId }) }),
    [],
  );
  /** Collab: what the host calls its decks now. Only a tab that a deck of the AI opened goes by it (#1303). */
  const nameHostDocs = useCallback((docs: readonly { docId: string; title: string }[]) => dispatch({ type: "hostTitles", titles: new Map(docs.map((d) => [d.docId, d.title])) }), []);
  /** Collab (#1012): a doc is no longer shared → its tab becomes a local document. No id = all of them (the host is gone). */
  const releaseHostDoc = useCallback((hostDocId?: string, content?: SharedContent) => dispatch({ type: "releaseHostDoc", hostDocId, content }), []);

  return {
    // active-document flat API (names match the old useDeckController state exactly)
    deck: active.history.present,
    setDeck,
    resetDeck,
    undoDeck,
    redoDeck,
    canUndo: active.history.past.length > 0,
    canRedo: active.history.future.length > 0,
    mdText: active.mdText,
    templateData: active.templateData,
    templateName: active.templateName,
    masterId: active.masterId,
    parseError: active.parseError,
    activeSlide: active.activeSlide,
    selected: active.selected,
    gotoLine: active.gotoLine,
    subMode: active.subMode,
    filePath: active.filePath,
    initSnapshot: active.initSnapshot,
    ...setters,
    // document collection (for tabs / multi-project addressing)
    docs: store.docs,
    activeId: store.activeId,
    createDoc,
    openDoc,
    switchDoc,
    closeDoc,
    linkHostDoc,
    patchDoc,
    fillTemplate,
    restoreTemplate,
    markSaved,
    setHostDocTemplate,
    setHostDeck,
    openHostDoc,
    nameHostDocs,
    releaseHostDoc,
  };
}
