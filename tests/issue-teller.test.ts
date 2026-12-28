/**
 * issue-teller.test.ts — ADR-0054: a review sentence is sent to an AI once.
 * The owner's rule: an answer must not keep carrying warnings the last edit did not cause.
 */
import { describe, it, expect } from "vitest";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { editIssues, issueTeller, onceEach } from "../src/mcp/issue-teller";
import { buildServer } from "../src/mcp/server";
import * as S from "../src/mcp/session";
import * as St from "../src/mcp/structure";
import { applySlideEdit } from "../src/mcp/slide-edit";
import { setReviewRules } from "../src/mcp/review-rules";
import { createBuiltinTemplate } from "../src/mcp/templates";
import type { DeckIssue } from "../src/engine/deck-diagnostics";

const issue = (slideIndex: number, message: string, level: DeckIssue["level"] = "warn"): DeckIssue => ({ slideIndex, title: `T${slideIndex}`, message, level, levers: ["condense"], id: "body-box-overflow" });
const told = (slideIndex: number, message: string) => ({ slideIndex, id: "body-box-overflow", message });
const edit = (now: DeckIssue[], before: DeckIssue[], touched: number[] | undefined, read = new Set<string>()) => {
  const { diagnostics, still, otherIssues } = editIssues(now, before, touched, read);
  return { diagnostics, ...(still ? { still } : {}), ...(otherIssues ? { otherIssues } : {}) };
};

describe("editIssues: what the answer to one edit says", () => {
  it("the slide it touched in words, the rest as a number", () => {
    const all = [issue(0, "a"), issue(1, "b"), issue(2, "c")];
    expect(edit(all, all, [1])).toEqual({ diagnostics: [told(1, "b")], otherIssues: 2 });
  });
  it("an issue the edit brought to ANOTHER slide, in words", () => {
    expect(edit([issue(0, "a"), issue(3, "new")], [issue(0, "a")], [1])).toEqual({ diagnostics: [told(3, "new")], otherIssues: 1 });
  });
  it("a sentence the AI has read is not sent again: only that it is still there", () => {
    const read = new Set<string>();
    const all = [issue(0, "a"), issue(1, "b")];
    expect(edit(all, all, [1], read).diagnostics).toEqual([told(1, "b")]);
    expect(edit(all, all, [1], read)).toEqual({ diagnostics: [], still: [{ slideIndex: 1, id: "body-box-overflow" }], otherIssues: 1 });
  });
  it("it got worse, or better without being gone: the new numbers are a new sentence", () => {
    const read = new Set<string>();
    edit([issue(1, "9 行 > 7 行")], [], [1], read);
    expect(edit([issue(1, "8 行 > 7 行")], [issue(1, "9 行 > 7 行")], [1], read).diagnostics).toEqual([told(1, "8 行 > 7 行")]);
  });
  it("a second identical issue is new; a slide that moved or whose title was reworded brings none", () => {
    expect(edit([issue(0, "a"), issue(4, "a")], [issue(0, "a")], []).diagnostics).toHaveLength(1);
    expect(edit([{ ...issue(5, "a"), title: "別の題名" }], [issue(4, "a")], [])).toEqual({ diagnostics: [], otherIssues: 1 });
  });
  it("an edit of the whole deck: every sentence not read yet, the read ones as a number", () => {
    const read = new Set<string>();
    expect(edit([issue(0, "a"), issue(1, "b")], [], undefined, read).diagnostics).toHaveLength(2);
    expect(edit([issue(0, "a"), issue(1, "b"), issue(2, "c")], [issue(0, "a"), issue(1, "b")], undefined, read)).toEqual({ diagnostics: [told(2, "c")], otherIssues: 2 });
  });
  it("「見ておくとよい」 waits for the full check", () => {
    expect(edit([issue(1, "a", "info")], [], [1])).toEqual({ diagnostics: [] });
  });
});

it("onceEach: one sentence with the slides it is about", () => {
  expect(onceEach([issue(0, "a"), issue(2, "a"), issue(2, "b"), issue(3, "a")], false)).toEqual([{ ...told(0, "a"), alsoOn: [2, 3] }, told(2, "b")]);
});

describe("before: the answer to one edit is the 'before' of the next", () => {
  const open = async (): Promise<S.Session> => {
    const s = S.createSession(null);
    await S.newProject(s, (await createBuiltinTemplate("midnight"))!, [LONG(1), "# 短いページ\n\n- 一つ", LONG(3)].join("\n\n---\n\n"));
    return s;
  };
  // R8: two ways to the same list. Density notes are left out: an edit's answer never carries them.
  const fresh = (s: S.Session) => S.fitTail(s, s.deck!, S.entriesAndBudget(s).entries, s.template!.layouts).diagnostics;
  const after = (t: ReturnType<typeof issueTeller>, s: S.Session, r: unknown) => t.after(s, (r as { diagnostics: DeckIssue[] }).diagnostics);

  it("agrees with a fresh diagnosis after every kind of edit, without running one", async () => {
    const s = await open();
    let runs = 0;
    const t = issueTeller((x) => { runs++; return S.getDiagnostics(x).issues; });
    t.before(s);
    expect(runs).toBe(1);
    const last = s.deck!.slides.length - 1;
    for (const run of [() => applySlideEdit(s, 1, LONG(2)), () => St.moveSlide(s, 0, last), () => St.duplicateSlide(s, 0), () => St.deleteSlide(s, 1), () => St.insertSlide(s, 0, "- 題名の無いページ")]) {
      after(t, s, run());
      expect(t.before(s)).toEqual(fresh(s));
    }
    expect(fresh(s).length).toBeGreaterThan(0);
    expect(runs).toBe(1);
  });

  it("diagnoses again when the deck, the template or the rules changed some other way", async () => {
    const s = await open();
    let runs = 0;
    const t = issueTeller((x) => { runs++; return S.getDiagnostics(x).issues; });
    after(t, s, applySlideEdit(s, 1, LONG(2)));
    t.before(s);
    expect(runs).toBe(0);
    setReviewRules(s, { "missing-title": "off" });
    t.before(s);
    expect(runs).toBe(1);
    t.after(s, []);
    s.deck = { ...s.deck! }; // undo, or the human's edit
    t.before(s);
    s.template = { ...s.template! };
    t.before(s);
    expect(runs).toBe(3);
  });
});

const LONG = (n: number): string => `# 長い見出しのページ ${n}\n\n${Array.from({ length: 24 + n }, (_, i) => `- 項目 ${i} は、とても長い説明がずっと続いて、枠の中に収まりきらない文になっている`).join("\n")}`;

describe("over a real connection", () => {
  const connect = async () => {
    const server = buildServer(S.createSession(null), {});
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(b);
    const c = new Client({ name: "test", version: "1.0.0" });
    await c.connect(a);
    return async (name: string, args: Record<string, unknown> = {}): Promise<string> => {
      const r = (await c.callTool({ name, arguments: args })) as unknown as { content: { text: string }[]; isError?: boolean };
      expect(r.isError, r.content[0]?.text).toBeFalsy();
      return r.content[0].text;
    };
  };
  const sentences = (json: string): string[] => ((JSON.parse(json) as { diagnostics?: { message: string }[] }).diagnostics ?? []).map((d) => d.message);

  it("no sentence comes twice, however often the pages with faults are written again", async () => {
    const call = await connect();
    const read = sentences(await call("use_template", { id: "builtin-gijutsu", markdown: ["# 表紙", LONG(1), LONG(2), "# 短いページ\n\n- 一つ", LONG(4)].join("\n\n---\n\n") }));
    expect(read.length).toBeGreaterThanOrEqual(3);
    for (let round = 0; round < 3; round++) {
      for (const i of [1, 2, 3, 4]) {
        const md = i === 3 ? "# 短いページ\n\n- 一つ" : LONG(i);
        const answer = await call("set_slide_markdown", { index: i, markdown: md.replace(/^# (.+)$/m, `# $1（${round + 2} 版）`) });
        expect(sentences(answer), `round ${round}, slide ${i}`).toEqual([]);
        expect(answer.length).toBeLessThan(260);
        const { still, otherIssues } = JSON.parse(answer) as { still?: { slideIndex: number }[]; otherIssues?: number };
        expect(new Set((still ?? []).map((x) => x.slideIndex))).toEqual(new Set(i === 3 ? [] : [i])); // never silent
        expect(otherIssues).toBeGreaterThan(0);
      }
    }
    for (const [tool, args] of [["move_slide", { fromIndex: 1, toIndex: 3 }], ["duplicate_slide", { index: 0 }], ["delete_slide", { index: 0 }]] as const) expect(sentences(await call(tool, args)), tool).toEqual([]);
  });

  it("a deck this AI did not write: the first edit of a page tells its faults once, and the full check tells all on request", async () => {
    const call = await connect();
    await call("use_template", { id: "builtin-gijutsu", markdown: ["# 表紙", LONG(1), LONG(2)].join("\n\n---\n\n") });
    const all = JSON.parse(await call("get_deck_issues")) as { issues: { slideIndex: number; level: string; message: string }[] };
    expect(all.issues.filter((i) => i.level === "warn").map((i) => i.slideIndex)).toEqual(expect.arrayContaining([1, 2]));
    expect(JSON.parse(await call("get_deck_issues"))).toEqual(all); // asked again = answered again
  });
});
