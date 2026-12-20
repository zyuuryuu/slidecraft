/**
 * scripts/visual-check/lib/match-boxes.mjs（#830 の 3：プレビューと PPTX の文字枠の突き合わせ）の純粋部分のテスト。
 * ブラウザでプレビューの枠を集める部分（preview-vs-pptx.ts）は実ブラウザが要るので、ここでは対応づけと判定を固定する。
 */
import { describe, it, expect } from "vitest";
import { matchBoxes, textKey, outside } from "../scripts/visual-check/lib/match-boxes.mjs";

const box = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
const kinds = (r: { kind: string }[]) => r.map((x) => x.kind);

describe("preview ↔ PPTX text-box matching (#830-3)", () => {
  it("textKey ignores whitespace, bullets, table separators and list numbering", () => {
    expect(textKey("・ 現場 データ\n取込")).toBe(textKey("現場データ取込"));
    expect(textKey("A | B | C")).toBe(textKey("ABC"));
    expect(textKey("1.まず社内アカウント")).toBe(textKey("まず社内アカウント"));
  });

  it("same text in the same frame → nothing to report; a moved frame → BOX_MISMATCH", () => {
    const p = [{ text: "市場機会", box: box(0.6, 0.42, 12.13, 0.9), overflow: false }];
    expect(matchBoxes([{ ...p[0], box: box(0.62, 0.42, 12.14, 0.9) }], p, 0.1)).toEqual([]);
    expect(kinds(matchBoxes([{ ...p[0], box: box(5, 3, 2, 0.5) }], p, 0.1))).toEqual(["BOX_MISMATCH"]);
  });

  it("an SVG <text> (glyph) only has to lie inside the PPTX frame", () => {
    expect(outside(box(1, 1, 0.5, 0.2), box(0.9, 0.9, 1, 0.5))).toBe(0);
    expect(outside(box(1, 1, 0.5, 0.2), box(1.2, 1, 1, 0.5))).toBeCloseTo(0.2, 5);
    const pptx = [{ text: "最適化エンジン", box: box(9.6, 3.94, 0.83, 0.52), overflow: false }];
    expect(matchBoxes([{ text: "最適化エンジン", box: box(9.61, 4.1, 0.79, 0.17), overflow: false, glyph: true }], pptx, 0.1)).toEqual([]);
    expect(kinds(matchBoxes([{ text: "最適化エンジン", box: box(1.6, 4.1, 0.79, 0.17), overflow: false, glyph: true }], pptx, 0.1))).toEqual(["BOX_MISMATCH"]);
  });

  it("text on one side only, and fit verdicts that disagree, are reported", () => {
    const r = matchBoxes(
      [{ text: "プレビューだけ", box: box(0, 0, 1, 1), overflow: false }, { text: "会期 2026", box: box(0.6, 1.7, 12, 0.5), overflow: true }, { text: "取込", box: box(8.7, 4, 0.2, 0.14), overflow: false, glyph: true }],
      [{ text: "PPTXだけ", box: box(0, 0, 1, 1), overflow: false }, { text: "会期 2026", box: box(0.6, 1.7, 12, 0.5), overflow: false }, { text: "取込", box: box(8.65, 4, 0.3, 0.16), overflow: true }],
      0.1,
    );
    expect(kinds(r).sort()).toEqual(["ONLY_PPTX", "ONLY_PREVIEW", "OVERFLOW_PPTX_ONLY", "OVERFLOW_PREVIEW_ONLY"]);
  });

  it("repeated labels pair with the nearest frame of the same text", () => {
    const pptx = [{ text: "OK", box: box(1, 1, 1, 0.3), overflow: false }, { text: "OK", box: box(5, 1, 1, 0.3), overflow: false }];
    const prev = [{ text: "OK", box: box(5, 1, 1, 0.3), overflow: false }, { text: "OK", box: box(1, 1, 1, 0.3), overflow: false }];
    expect(matchBoxes(prev, pptx, 0.1)).toEqual([]);
  });
});
