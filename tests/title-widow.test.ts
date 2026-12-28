/** 題名の最後の行に 1〜2 文字だけ残さない（drawn-text）。 */
import { describe, it, expect } from "vitest";
import { measureLines } from "../src/engine/title-fit";
import { drawnText } from "../src/engine/drawn-text";
import type { SlideIR } from "../src/engine/slide-schema";
import { loadTemplate, type PlaceholderInfo } from "../src/engine/template-loader";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const slide = (title: string) => ({ placeholders: [{ idx: "15", paragraphs: [{ segments: [{ text: title }] }] }] }) as unknown as SlideIR;
const DIR = resolve(__dirname, "../public/templates/slide");
const BOX = { w: 2.7, h: 2.4, fontSize: 22 };
const at = (title: string, flush: boolean) => {
  const s = slide(title);
  const { paragraphs, titlePt } = drawnText(s, s.placeholders[0], { style: BOX as PlaceholderInfo["style"], flush });
  return { lines: paragraphs[0].segments.map((x) => x.text).join("").split("\n"), titlePt };
};

describe("題名の最後の 1〜2 文字だけの行", () => {
  it("文節の切れ目で折り、大きさは変えない（以前は縮めて行を減らした）", () => {
    expect(at("申請業務の見直し案", true)).toEqual({ lines: ["申請業務の", "見直し案"], titlePt: undefined });
    expect(at("関係者から集めた意見と要望", true)).toEqual({ lines: ["関係者から", "集めた意見と要望"], titlePt: undefined });
    expect(at("題名", true)).toEqual({ lines: ["題名"], titlePt: undefined });
  });
  it("印の無い枠（会社のテンプレート）では、1〜2 文字だけが残るときだけ折り、きれいに折れる題名は変えない", () => {
    expect(at("申請業務の見直し案", false)).toEqual({ lines: ["申請業務の", "見直し案"], titlePt: undefined });
    expect(at("申請業務の見直し案と予算", false)).toEqual({ lines: ["申請業務の見直し案と予算"], titlePt: undefined });
  });
  it("左帯の題名は、8 文字までテンプレートの大きさのまま 1 行に入る", async () => {
    for (const f of readdirSync(DIR).filter((n) => /Pitch|マガジン/.test(n))) {
      const { layouts } = await loadTemplate(readFileSync(resolve(DIR, f)));
      const title = layouts.find((l) => l.name === "Content.1Body.Single")!.placeholders.find((p) => p.type === "title")!;
      expect(title.flush).toBe(true);
      expect(measureLines([{ segments: [{ text: "縦の流れ図と説明" }] }], title.style, title.style.fontSize).lines).toBe(1);
    }
  });
});
