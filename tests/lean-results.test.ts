/** lean-results.test.ts — ADR-0051: what an AI gets back after an edit (src/mcp/lean-results.ts). */
import { describe, it, expect } from "vitest";
import { leanEdit, leanHints, isLean } from "../src/mcp/lean-results";

describe("leanEdit", () => {
  const base = { ok: true, changed: true, beforeMd: "# 前", diagnostics: [], budget: null };
  it("drops the budget (the template's, always the same) and the Markdown the AI has: before the edit, and after it when it is what was sent", () => {
    const r = leanEdit({ ...base, afterMd: "<!-- slide: Content -->\n# 後\n\n- 一点\n" }, "# 後\n\n- 一点") as Record<string, unknown>;
    expect(r).toEqual({ ok: true, changed: true, layout: "Content", diagnostics: [] });
  });
  it("returns the Markdown when it differs from what was sent (a kept figure), or when the tool took none", () => {
    const afterMd = "<!-- slide: Content -->\n# 後\n\n```diagram\ntype: flowchart\n```\n";
    expect(leanEdit({ ...base, afterMd }, "# 後")).toMatchObject({ afterMd });
    expect(leanEdit({ ...base, afterMd })).toMatchObject({ afterMd });
  });
  it("leaves a refusal alone", () => {
    const no = { ok: false, error: "x" };
    expect(leanEdit(no)).toBe(no);
  });
});

it("leanHints: each tool + arguments once, without the sentence the issue already says, and no packet that reads the slide again", () => {
  const h = (slideIndex: number) => ({ slideIndex, tool: "convert_bullets_to_table" as const, reason: "表にできます", args: { index: slideIndex } });
  const packet = { slideIndex: 1, tool: "get_slide_fix_request" as const, reason: "長い", args: { index: 1 } };
  expect(leanHints([h(1), h(1), packet, h(2)])).toEqual([{ slideIndex: 1, tool: "convert_bullets_to_table", args: { index: 1 } }, { slideIndex: 2, tool: "convert_bullets_to_table", args: { index: 2 } }]);
});

it("isLean: a model reads solo and collab AI connections, a program reads the GUI's", () => {
  expect(isLean({ solo: true, sharedOnly: false })).toBe(true);
  expect(isLean({ sharedOnly: true })).toBe(true);
  expect(isLean({ sharedOnly: false })).toBe(false);
});
