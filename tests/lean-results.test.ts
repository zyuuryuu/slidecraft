/** lean-results.test.ts — ADR-0051: what an AI gets back after an edit (src/mcp/lean-results.ts). */
import { describe, it, expect } from "vitest";
import { changedIssues, issueMemory, leanEdit, leanHints, isLean } from "../src/mcp/lean-results";
import * as S from "../src/mcp/session";
import * as St from "../src/mcp/structure";
import { applySlideEdit } from "../src/mcp/slide-edit";
import { setReviewRules } from "../src/mcp/review-rules";
import { createBuiltinTemplate } from "../src/mcp/templates";
import type { DeckIssue } from "../src/engine/deck-diagnostics";

const issue = (slideIndex: number, message: string, title = `T${slideIndex}`): DeckIssue => ({ slideIndex, title, message, level: "warn", levers: ["condense"], id: "body-box-overflow" });

describe("changedIssues", () => {
  it("keeps the issues of the touched slides and counts the rest", () => {
    const all = [issue(0, "a"), issue(1, "b"), issue(2, "c")];
    expect(changedIssues(all, all, [1])).toEqual({ diagnostics: [all[1]], otherIssues: 2 });
  });
  it("reports an issue the edit brought to ANOTHER slide", () => {
    const now = [issue(0, "a"), issue(3, "new")];
    expect(changedIssues(now, [issue(0, "a")], [1])).toEqual({ diagnostics: [now[1]], otherIssues: 1 });
  });
  it("a second identical issue is new, and a slide that only moved is not", () => {
    expect(changedIssues([issue(0, "a", "X"), issue(4, "a", "X")], [issue(0, "a", "X")], []).diagnostics).toHaveLength(1);
    expect(changedIssues([issue(5, "a", "X")], [issue(4, "a", "X")], [])).toEqual({ diagnostics: [], otherIssues: 1 });
  });
  it("an edit of the whole deck returns every issue", () => {
    const all = [issue(0, "a"), issue(1, "b")];
    expect(changedIssues(all, all, undefined)).toEqual({ diagnostics: all });
  });
});

describe("leanEdit", () => {
  const base = { ok: true, changed: true, beforeMd: "# 前", diagnostics: [], budget: null };
  const at = { before: [], touched: [0] };
  it("drops the Markdown the AI has: before the edit, and after it when it is what was sent", () => {
    const r = leanEdit({ ...base, afterMd: "<!-- slide: Content -->\n# 後\n\n- 一点\n" }, { ...at, sent: "# 後\n\n- 一点" }) as Record<string, unknown>;
    expect(r).toEqual({ ok: true, changed: true, budget: null, layout: "Content", diagnostics: [] });
  });
  it("returns the Markdown when it differs from what was sent (a kept figure), or when the tool took none", () => {
    const afterMd = "<!-- slide: Content -->\n# 後\n\n```diagram\ntype: flowchart\n```\n";
    expect(leanEdit({ ...base, afterMd }, { ...at, sent: "# 後" })).toMatchObject({ afterMd });
    expect(leanEdit({ ...base, afterMd }, at)).toMatchObject({ afterMd });
  });
  it("leaves a refusal alone", () => {
    const no = { ok: false, error: "x" };
    expect(leanEdit(no, at)).toBe(no);
  });
});

it("leanHints: each tool + arguments once, without the sentence the issue already says", () => {
  const h = (slideIndex: number) => ({ slideIndex, tool: "get_slide_fix_request" as const, reason: "長い", args: { index: slideIndex } });
  expect(leanHints([h(1), h(1), h(2)])).toEqual([{ slideIndex: 1, tool: "get_slide_fix_request", args: { index: 1 } }, { slideIndex: 2, tool: "get_slide_fix_request", args: { index: 2 } }]);
});

it("isLean: a model reads solo and collab AI connections, a program reads the GUI's", () => {
  expect(isLean({ solo: true, sharedOnly: false })).toBe(true);
  expect(isLean({ sharedOnly: true })).toBe(true);
  expect(isLean({ sharedOnly: false })).toBe(false);
});

describe("issueMemory: the answer to one edit is the 'before' of the next", () => {
  const long = (n: number): string => `# 長い見出しのページ ${n}\n\n${Array.from({ length: 14 }, (_, i) => `- 項目 ${i} は、とても長い説明がずっと続いて、枠の中に収まりきらない文になっている`).join("\n")}`;
  const open = async (): Promise<S.Session> => {
    const s = S.createSession(null);
    await S.newProject(s, (await createBuiltinTemplate("midnight"))!, [long(1), "# 短いページ\n\n- 一つ", long(3)].join("\n\n---\n\n"));
    return s;
  };
  // R8: two ways to the same list. Density notes are left out: an edit's answer never carries them.
  const fresh = (s: S.Session) => S.fitTail(s, s.deck!, S.entriesAndBudget(s).entries, s.template!.layouts).diagnostics;

  it("agrees with a fresh diagnosis after every kind of edit, without running one", async () => {
    const s = await open();
    let runs = 0;
    const m = issueMemory((x) => { runs++; return S.getDiagnostics(x).issues; });
    m.before(s);
    expect(runs).toBe(1);
    const last = s.deck!.slides.length - 1;
    for (const edit of [() => applySlideEdit(s, 1, long(2)), () => St.moveSlide(s, 0, last), () => St.duplicateSlide(s, 0), () => St.deleteSlide(s, 1), () => St.insertSlide(s, 0, "- 題名の無いページ")]) {
      m.after(s, edit());
      expect(m.before(s)).toEqual(fresh(s));
    }
    expect(fresh(s).length).toBeGreaterThan(0);
    expect(runs).toBe(1);
  });

  it("diagnoses again when the deck, the template or the rules changed some other way", async () => {
    const s = await open();
    let runs = 0;
    const m = issueMemory((x) => { runs++; return S.getDiagnostics(x).issues; });
    m.after(s, applySlideEdit(s, 1, long(2)));
    m.before(s);
    expect(runs).toBe(0);
    setReviewRules(s, { "missing-title": "off" });
    m.before(s);
    expect(runs).toBe(1);
    m.after(s, { diagnostics: [] });
    s.deck = { ...s.deck! }; // undo, or the human's edit
    m.before(s);
    s.template = { ...s.template! };
    m.before(s);
    expect(runs).toBe(3);
  });
});
