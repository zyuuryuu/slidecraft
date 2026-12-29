/**
 * document-store.test.ts — the multi-document core: per-doc history + isolation.
 * The reducer is pure, so we drive it directly (no React).
 */
import { describe, it, expect } from "vitest";
import { documentReducer, makeDoc, type Store } from "../src/components/useDocumentStore";
import type { DeckIR } from "../src/engine/slide-schema";

const deck = (n: number) => ({ slides: Array.from({ length: n }, () => ({})) }) as unknown as DeckIR;
const setDeck = (next: DeckIR | null, mode: "commit" | "silent" | "coalesce", ts = 1) =>
  ({ type: "history", action: { type: "set", next, mode, ts, coalesceMs: 600 } }) as const;
const deckOf = (title: string) => ({ slides: [{ title }] }) as unknown as DeckIR;
const undo = { type: "history", action: { type: "undo" } } as const;

const one = (): Store => ({ docs: [makeDoc({ id: "a", mdText: "A" })], activeId: "a" });
const byId = (s: Store, id: string) => s.docs.find((d) => d.id === id)!;

describe("documentReducer — history (active doc)", () => {
  it("commit pushes undo steps; undo restores the previous deck", () => {
    let s = one();
    s = documentReducer(s, setDeck(deck(1), "commit"));
    s = documentReducer(s, setDeck(deck(2), "commit"));
    expect(byId(s, "a").history.present).toEqual(deck(2));
    expect(byId(s, "a").history.past.length).toBe(2); // [null, deck1]
    s = documentReducer(s, undo);
    expect(byId(s, "a").history.present).toEqual(deck(1));
  });

  it("silent updates present without touching the undo stack", () => {
    const s = documentReducer(one(), setDeck(deck(1), "silent"));
    expect(byId(s, "a").history.present).toEqual(deck(1));
    expect(byId(s, "a").history.past.length).toBe(0);
  });

  it("coalesce merges rapid edits within the window into one step", () => {
    let s = documentReducer(one(), setDeck(deck(1), "commit", 100));
    s = documentReducer(s, setDeck(deck(2), "coalesce", 200)); // 200-100 < 600 → no new step
    expect(byId(s, "a").history.past.length).toBe(1);
    expect(byId(s, "a").history.present).toEqual(deck(2));
  });
});

describe("documentReducer — per-doc fields", () => {
  it("patchActiveFn updates the active doc by value and by updater", () => {
    let s = documentReducer(one(), { type: "patchActiveFn", fn: () => ({ activeSlide: 3 }) });
    expect(byId(s, "a").activeSlide).toBe(3);
    s = documentReducer(s, { type: "patchActiveFn", fn: (d) => ({ selected: new Set([...d.selected, 5]) }) });
    expect([...byId(s, "a").selected].sort()).toEqual([0, 5]);
  });
});

describe("documentReducer — document collection + ISOLATION", () => {
  it("newDoc adds + activates, and editing it leaves the other doc untouched", () => {
    let s = documentReducer(one(), setDeck(deck(1), "commit")); // doc a → deck1
    s = documentReducer(s, { type: "newDoc", doc: makeDoc({ id: "b", mdText: "B" }), activate: true });
    expect(s.activeId).toBe("b");
    expect(s.docs.length).toBe(2);
    s = documentReducer(s, setDeck(deck(9), "commit")); // edits ACTIVE (b)
    expect(byId(s, "b").history.present).toEqual(deck(9));
    // the first document is fully preserved — the destroy-in-place bug is gone
    expect(byId(s, "a").history.present).toEqual(deck(1));
    expect(byId(s, "a").mdText).toBe("A");
  });

  it("opening a project (deck wrapped into a fresh-history new doc) preserves the current one", () => {
    let s = documentReducer(one(), setDeck(deck(3), "commit")); // current doc a → deck3 (+1 undo step)
    const opened = makeDoc({ id: "b", title: "proj", history: { past: [], present: deck(7), future: [], lastTs: 0 }, mdText: "MD" });
    s = documentReducer(s, { type: "newDoc", doc: opened, activate: true });
    expect(s.activeId).toBe("b");
    expect(byId(s, "b").history.present).toEqual(deck(7));
    expect(byId(s, "b").title).toBe("proj");
    // the previously open project is fully intact, including its own undo history
    expect(byId(s, "a").history.present).toEqual(deck(3));
    expect(byId(s, "a").history.past.length).toBe(1);
  });

  describe("collab: a host doc and its tab (ADR-0047)", () => {
    const shared = (title: string) => ({ deck: deckOf(title), template: { id: title } as never, templateName: title });
    const hostDoc = (id: string) => makeDoc({ id, hostDocId: `H-${id}`, history: { past: [], present: deckOf(id), future: [], lastTs: 0 } });

    it("a deck the AI made takes the blank tab in front (#1034), else opens in the background", () => {
      let s: Store = { docs: [makeDoc({ id: "a" })], activeId: "a" };
      s = documentReducer(s, { type: "hostDoc", doc: hostDoc("x") });
      expect(s.docs).toHaveLength(1);
      expect(s.docs[0]).toMatchObject({ id: "a", hostDocId: "H-x" });
      s = documentReducer(s, { type: "hostDoc", doc: hostDoc("y") });
      expect(s.docs.map((d) => d.hostDocId)).toEqual(["H-x", "H-y"]);
      expect(s.activeId).toBe("a");
    });
    it("a tab where the manuscript is being typed is not blank", () => {
      const s = documentReducer({ docs: [makeDoc({ id: "a", subMode: "import" })], activeId: "a" }, { type: "hostDoc", doc: hostDoc("x") });
      expect(s.docs).toHaveLength(2);
    });
    it("the host's deck lands in ITS tab, whichever is in front", () => {
      const s = documentReducer({ docs: [makeDoc({ id: "a" }), hostDoc("x")], activeId: "a" }, { type: "hostDeck", hostDocId: "H-x", deck: deckOf("new"), mode: "commit", ts: 1 });
      expect(s.docs[0].history.present).toBeNull();
      expect(s.docs[1].history).toMatchObject({ present: deckOf("new"), past: [deckOf("x")] });
    });
    it("sharing ends: the final content stays (one undo step if the tab had not shown it); no content = keep what it shows", () => {
      const start: Store = { docs: [hostDoc("x"), hostDoc("y")], activeId: "x" };
      const same = documentReducer(start, { type: "releaseHostDoc", hostDocId: "H-x", content: shared("x") });
      expect(same.docs[0].history.past).toEqual([]);
      const newer = documentReducer(start, { type: "releaseHostDoc", hostDocId: "H-x", content: shared("z") });
      expect(newer.docs[0]).toMatchObject({ hostDocId: undefined, templateName: "z", history: { present: deckOf("z"), past: [deckOf("x")] } });
      expect(newer.docs[1].hostDocId).toBe("H-y");
      const all = documentReducer(start, { type: "releaseHostDoc" });
      expect(all.docs.map((d) => [d.hostDocId, d.history.present])).toEqual([[undefined, deckOf("x")], [undefined, deckOf("y")]]);
    });
  });

  it("newDoc with activate:false opens a BACKGROUND tab (collab mode b — no view switch)", () => {
    let s = one();
    s = documentReducer(s, { type: "newDoc", doc: makeDoc({ id: "b", title: "AI", hostDocId: "H-B" }), activate: false });
    expect(s.docs.map((d) => d.id)).toEqual(["a", "b"]); // tab added…
    expect(s.activeId).toBe("a"); // …but the active view did NOT switch
    expect(byId(s, "b").hostDocId).toBe("H-B");
  });

  it("patchDoc links a SPECIFIC (non-active) tab to a host doc — race-free", () => {
    let s: Store = { docs: [makeDoc({ id: "a" }), makeDoc({ id: "b" })], activeId: "b" };
    s = documentReducer(s, { type: "patchDoc", id: "a", patch: { hostDocId: "SEED" } });
    expect(byId(s, "a").hostDocId).toBe("SEED"); // the seed tab is linked…
    expect(byId(s, "b").hostDocId).toBeUndefined(); // …not the active one
    expect(s.activeId).toBe("b");
  });

  it("initSnapshot (Initialize snapshot) is per-doc — switching docs never leaks doc A's snapshot into doc B (#160)", () => {
    // doc A opens Initialize: snapshot = its own deck.
    let s = documentReducer(one(), setDeck(deck(1), "commit")); // doc a → deck1
    s = documentReducer(s, { type: "patchActiveFn", fn: () => ({ subMode: "import", initSnapshot: deck(1) }) });
    expect(byId(s, "a").initSnapshot).toEqual(deck(1));

    // A file-open activates doc B in the background, then switches to it (repro step 2).
    s = documentReducer(s, {
      type: "newDoc",
      doc: makeDoc({ id: "b", history: { past: [], present: deck(2), future: [], lastTs: 0 } }),
      activate: true,
    });
    expect(byId(s, "b").initSnapshot ?? null).toBeNull(); // doc B starts with NO snapshot of its own

    // doc B enters Initialize too: its OWN snapshot, independent of A's.
    s = documentReducer(s, { type: "patchActiveFn", fn: () => ({ subMode: "import", initSnapshot: deck(2) }) });
    expect(byId(s, "b").initSnapshot).toEqual(deck(2));

    // Switch back to A (still "import", still frozen from step 1) — A's snapshot must be UNCHANGED
    // by anything that happened to B (this is exactly the cross-doc leak #160 reports).
    s = documentReducer(s, { type: "switchDoc", id: "a" });
    expect(byId(s, "a").subMode).toBe("import");
    expect(byId(s, "a").initSnapshot).toEqual(deck(1)); // NOT deck(2)
  });

  it("switchDoc changes the active doc; closeDoc removes it and reactivates a neighbor; closing the last one leaves an empty one", () => {
    const blank = makeDoc({ id: "new", title: "無題" });
    let s: Store = { docs: [makeDoc({ id: "a" }), makeDoc({ id: "b" }), makeDoc({ id: "c", templateName: "わが社の型", masterId: "m1", mdText: "C", filePath: "c.scft" })], activeId: "c" };
    s = documentReducer(s, { type: "switchDoc", id: "a" });
    expect(s.activeId).toBe("a");
    s = documentReducer(s, { type: "closeDoc", id: "a", blank });
    expect(s.docs.map((d) => d.id)).toEqual(["b", "c"]);
    expect(s.activeId).toBe("b");
    s = documentReducer(s, { type: "closeDoc", id: "b", blank });
    expect(s.docs.map((d) => d.id)).toEqual(["c"]);
    s = documentReducer(s, { type: "closeDoc", id: "c", blank }); // last → a new empty document, with the template in use
    expect(s).toEqual({ docs: [{ ...blank, templateName: "わが社の型", masterId: "m1" }], activeId: "new" });
  });

  it("an opened document takes the empty tab in front; ＋ adds a tab, and an empty tab in the background stays", () => {
    const opened = (id: string) => makeDoc({ id, history: { past: [], present: deck(1), future: [], lastTs: 0 } });
    let s: Store = { docs: [makeDoc({ id: "a" })], activeId: "a" };
    s = documentReducer(s, { type: "newDoc", doc: opened("f"), activate: true });
    expect([s.docs.map((d) => d.id), s.activeId]).toEqual([["f"], "f"]);
    s = documentReducer(s, { type: "newDoc", doc: makeDoc({ id: "n" }), activate: true });
    s = documentReducer(s, { type: "newDoc", doc: makeDoc({ id: "n2" }), activate: true });
    expect([s.docs.map((d) => d.id), s.activeId]).toEqual([["f", "n", "n2"], "n2"]);
    s = documentReducer({ ...s, activeId: "f" }, { type: "newDoc", doc: opened("g"), activate: true });
    expect(s.docs.map((d) => d.id)).toEqual(["f", "n", "n2", "g"]);
  });
});

describe("documentReducer — patchHostDoc (#616: host テンプレ差し替えをその host doc のタブへ)", () => {
  it("hostDocId が一致するタブだけを patch し、undo 履歴・アクティブは触らない／一致が無ければ no-op", () => {
    let s: Store = { docs: [makeDoc({ id: "a", hostDocId: "h1", templateName: "old" }), makeDoc({ id: "b", hostDocId: "h2", templateName: "keep" })], activeId: "b" };
    s = documentReducer(s, setDeck(deck(1), "commit"));
    const before = byId(s, "b").history;
    s = documentReducer(s, { type: "patchHostDoc", hostDocId: "h1", patch: { templateName: "new" } });
    expect(byId(s, "a").templateName).toBe("new");
    expect(byId(s, "b").templateName).toBe("keep");
    expect(byId(s, "b").history).toBe(before);
    expect(s.activeId).toBe("b");
    const same = documentReducer(s, { type: "patchHostDoc", hostDocId: "zzz", patch: { templateName: "x" } });
    expect(same).toBe(s);
  });
});
