/**
 * malformed-ops-reject-776.test.ts — #776: an ops array that parses, names an `op`, but is malformed
 * within ONE family (a missing key, an out-of-range value, an unknown op name) is rejected — the slide
 * is unchanged and the notice names where the array is wrong — instead of becoming the slide body as
 * the array's text (the pre-#776 full-text "fallback").
 *
 * Same reasoning as #764: once a reply parses as an array whose elements carry `op`, the intent is ops,
 * not "write this JSON into the body". One judge (R8) — malformedOpsNotice in slide-edit-route.ts — runs
 * only after every ops route has declined the reply, so a reply any route accepts is untouched. Every door
 * (GUI routeSlideEdit, refine/batch routeOpsReply, MCP set_slide_markdown) gets it through routeSlideEdit.
 * A string that does not parse as an array, and an array with no `op` key ([1, 2]), keep the Markdown path.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import * as S from "../src/mcp/session";
import * as E from "../src/mcp/slide-edit";
import { GuardError } from "../src/mcp/guard-errors";
import { routeSlideEdit, routeOpsReply, editNoticeOf, malformedOpsNotice, mixedOpsNotice } from "../src/engine/slide-edit-route";
import { parseMd } from "../src/engine/md-parser";
import { loadTemplate } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { batchEditDeck } from "../src/engine/refine";
import type { SlideIR } from "../src/engine/slide-schema";

let templateBytes: Buffer;
beforeAll(() => {
  templateBytes = readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx"));
});

const DECK = [
  "# 表紙",
  "# 中身\n\n- 一\n- 二\n- 三",
  "# 表\n\n| 項目 | 値 |\n| --- | --- |\n| 売上 | 100 |",
  "# 図\n\n- 説明\n\n```diagram\ntype: flowchart\nnodes:\n  - id: a\n    label: 受付\n  - id: b\n    label: 処理\nedges:\n  - from: a\n    to: b\n```",
].join("\n\n---\n\n");
const bodyOf = (sl: SlideIR) => sl.placeholders.find((p) => p.idx !== "0" && p.idx !== "15")!.idx;

async function twin() {
  const mk = async () => { const s = S.createSession(null); await S.newProject(s, templateBytes, DECK); return s; };
  return [await mk(), await mk()] as const;
}

// [name, slide index, ops, fragments the notice must contain]
const MALFORMED: Array<[string, number, (sl: SlideIR) => unknown[], string[]]> = [
  ["field: setField without text (the #776 repro)", 1, (sl) => [{ op: "setField", idx: bodyOf(sl) }], ["setField", "text"]],
  ["data: setCell with a negative row", 2, () => [{ op: "setCell", row: -1, col: 1, text: "x" }], ["setCell", "row"]],
  ["diagram: nodeUpdate without id (was: silently the body, no notice at all)", 3, () => [{ op: "nodeUpdate", label: "窓口" }], ["nodeUpdate", "id"]],
  ["design: relayout with an unknown direction (was: silently the body)", 3, () => [{ op: "relayout", direction: "XX" }], ["relayout", "direction"]],
  ["one family + an unknown op name", 1, (sl) => [{ op: "setField", idx: bodyOf(sl), text: "x" }, { op: "notAnOp" }], ["notAnOp"]],
  ["only an unknown op name", 1, () => [{ op: "notAnOp", text: "x" }], ["notAnOp"]],
];

describe("#776 engine: a parseable single-family malformed ops array → route 'rejected' (slide unchanged)", () => {
  for (const [name, i, ops, frags] of MALFORMED) {
    it(name, async () => {
      const [s] = await twin();
      const old = s.deck!.slides[i];
      const raw = JSON.stringify(ops(old));
      expect(mixedOpsNotice(raw), "not a #764 mixed array").toBeNull();
      const r = routeSlideEdit(old, raw);
      expect(r.route).toBe("rejected");
      expect(r.slide).toBeNull();
      expect(r.skipped).toBe(0);
      expect(r.notices).toEqual([malformedOpsNotice(raw)]);
      expect(r.warnings).toEqual(r.notices);
      expect(r.notices[0]).toContain("[ops拒否]");
      expect(r.notices[0]).toContain("スライドは変更していません");
      for (const f of frags) expect(r.notices[0], f).toContain(f);
      expect(editNoticeOf(r)).toBe(r.notices[0]);
      expect(routeOpsReply(old, raw)).toEqual(r);
    });
  }
  it("a ```json-fenced malformed array is rejected the same way", () => {
    const old = parseMd("# 中身\n\n- 一").slides[0];
    const raw = "```json\n" + JSON.stringify([{ op: "setField", idx: bodyOf(old) }]) + "\n```";
    expect(routeSlideEdit(old, raw).route).toBe("rejected");
  });
  it("names the first bad element by its position (0-based) so the agent can fix that op", () => {
    const old = parseMd("# 中身\n\n- 一").slides[0];
    const raw = JSON.stringify([{ op: "setField", idx: bodyOf(old), text: "ok" }, { op: "setField", idx: bodyOf(old) }]);
    expect(malformedOpsNotice(raw)).toContain("[1]");
  });
});

describe("#776 invariant: only an array whose elements carry `op` is judged; valid ops and Markdown are untouched", () => {
  const TEXT = parseMd("# 中身\n\n- 一\n- 二\n- 三").slides[0];
  it("a string that does not parse as an array keeps the Markdown path", () => {
    for (const raw of ["[ここは JSON ではない]", "```json\n{ \"op\": \"setField\" }\n```", "# 中身\n\n- 一"]) {
      expect(malformedOpsNotice(raw), raw).toBeNull();
      expect(routeSlideEdit(TEXT, raw).route, raw).toBe("markdown");
    }
  });
  it("an array with no `op` key keeps the Markdown path", () => {
    for (const raw of ["[1, 2]", JSON.stringify([{ text: "x" }])]) {
      expect(malformedOpsNotice(raw), raw).toBeNull();
      expect(routeSlideEdit(TEXT, raw).route, raw).toBe("markdown");
    }
  });
  it("a well-formed single-family array is still applied (field-ops), not judged", () => {
    const raw = JSON.stringify([{ op: "setField", idx: bodyOf(TEXT), text: "一だけ" }]);
    expect(malformedOpsNotice(raw)).toBeNull();
    expect(routeSlideEdit(TEXT, raw).route).toBe("field-ops");
  });
  it("a mixed array keeps the #764 notice (mixed is judged first)", () => {
    const raw = JSON.stringify([{ op: "setField", idx: bodyOf(TEXT) }, { op: "setCell", row: 1, col: 1, text: "x" }]);
    expect(routeSlideEdit(TEXT, raw).notices).toEqual([mixedOpsNotice(raw)]);
  });
});

describe("#776 MCP ≡ GUI: set_slide_markdown rejects a malformed array with the GUI's notice, deck untouched", () => {
  for (const [name, i, ops] of MALFORMED) {
    it(name, async () => {
      const [s, md] = await twin();
      const old = s.deck!.slides[i];
      const raw = JSON.stringify(ops(old));
      const gui = routeSlideEdit(old, raw);
      let err: unknown;
      try { E.applySlideEdit(s, i, raw); } catch (e) { err = e; }
      expect(err).toBeInstanceOf(GuardError);
      expect((err as GuardError).code).toBe("invalid-argument");
      expect((err as GuardError).message).toBe(gui.notices[0]);
      expect(s.deck).toEqual(md.deck);
      expect(s.dirty).toBe(md.dirty);
    });
  }
});

describe("#776 batch edit: a malformed reply is not applied (recorded unapplied with the notice)", () => {
  it("batchEditDeck: no change, route record 'rejected' applied:false + notice (was: the JSON became the body)", async () => {
    const tpl = await loadTemplate(templateBytes);
    const catalog = buildCatalog(tpl);
    const deck = parseMd(DECK, catalog);
    const raw = JSON.stringify([{ op: "setField", idx: bodyOf(deck.slides[1]) }]);
    const res = await batchEditDeck(deck, catalog, { indices: [1], instruction: "x", aiFix: async () => ({ ok: true, markdown: raw }) });
    expect(res.changes).toEqual([]);
    expect(res.deck).toEqual(deck);
    expect(res.routes).toEqual([{ slideIndex: 1, route: "rejected", skipped: 0, applied: false, notices: [malformedOpsNotice(raw)] }]);
  });
});
