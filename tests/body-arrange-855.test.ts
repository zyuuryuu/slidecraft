/**
 * body-arrange-855.test.ts — #855 (ADR-0044 D2): text + one figure inside ONE body region (owner request
 * 2026-12-19): stack (text above, figure below) and fill (figure where the most space is left).
 */
import { describe, it, expect } from "vitest";
import { arrangeBody } from "../src/engine/body-arrange";
import { wrapToWidth } from "../src/engine/draw-target";

const BOX = { x: 0.6, y: 1.7, w: 12.1, h: 5 };
const PT = 18;
const heightFor = (paras: string[]) => (w: number) => paras.reduce((n, p) => n + wrapToWidth(p, w * 72, PT).length, 0) * (PT * 1.25) / 72;
const SHORT = heightFor(["売上は前年比 12% 増。", "主因は新規顧客の獲得。"]);
// 13 one-line points (~28 full-width chars): ≈4.1in at full width → too tall to leave room below.
const LONG = heightFor(Array.from({ length: 13 }, (_, i) => `論点${i + 1}：背景と課題、対応方針、期待効果、残るリスクを説明。`));

describe("stack", () => {
  it("text on top at its measured height, figure takes the rest below, nothing overlaps", () => {
    const a = arrangeBody({ box: BOX, textHeight: SHORT, aspect: 3 }, "stack");
    expect(a.text).toEqual({ x: BOX.x, y: BOX.y, w: BOX.w, h: SHORT(BOX.w) });
    expect(a.figure.y).toBeCloseTo(a.text.y + a.text.h + 0.2, 9);
    expect(a.figure.y + a.figure.h).toBeCloseTo(BOX.y + BOX.h, 9);
    expect(a.issues).toEqual([]);
  });
  it("too much text leaves too little room → reported, never squeezed silently", () => {
    expect(arrangeBody({ box: BOX, textHeight: LONG, aspect: 3 }, "stack").issues.length).toBeGreaterThan(0);
  });
});

describe("fill: the figure goes where the space is", () => {
  it("short text + wide table → below the text", () => {
    const a = arrangeBody({ box: BOX, textHeight: SHORT, aspect: 3 }, "fill");
    expect(a.mode).toBe("fill");
    expect(a.figure.w).toBeCloseTo(BOX.w, 9); // full width under the text
    expect(a.figure.y).toBeGreaterThan(a.text.y);
  });
  it("long text + tall diagram → beside a narrowed text column", () => {
    const a = arrangeBody({ box: BOX, textHeight: LONG, aspect: 0.8 }, "fill");
    expect(a.figure.x).toBeGreaterThan(a.text.x + a.text.w - 1e-9);
    expect(a.text.w).toBeGreaterThanOrEqual((BOX.w - 0.2) * 0.5 - 1e-9);
    expect(LONG(a.text.w)).toBeLessThanOrEqual(BOX.h + 1e-9); // the text still fits
    expect(a.issues).toEqual([]);
  });
  it("is deterministic", () => {
    const i = { box: BOX, textHeight: LONG, aspect: 1.6 };
    expect(arrangeBody(i, "fill")).toEqual(arrangeBody(i, "fill"));
  });
});
