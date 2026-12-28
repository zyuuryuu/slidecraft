/** 題名の最後の行に 1〜2 文字だけ残るとき、少し小さくして行を減らす（内蔵テンプレートの枠だけ）。 */
import { describe, it, expect } from "vitest";
import { measureLines, titleFontPt } from "../src/engine/title-fit";
import type { SlideIR } from "../src/engine/slide-schema";
import { loadTemplate } from "../src/engine/template-loader";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";

const slide = (title: string) => ({ placeholders: [{ idx: "15", paragraphs: [{ segments: [{ text: title }] }] }] }) as unknown as SlideIR;
const DIR = resolve(__dirname, "../public/templates/slide");
const BOX = { w: 2.7, h: 2.4, fontSize: 22 };
const at = (title: string, keepTogether?: boolean, box = BOX) => { const s = slide(title); return titleFontPt(s, s.placeholders[0], box, keepTogether); };

describe("題名の最後の 1〜2 文字だけの行", () => {
  it("少し小さくすれば 1 行に入る題名は、1 行にする", () => {
    expect(at("申請業務の見直し案", true)).toBeLessThan(22);
    expect(at("申請業務の見直し案", true)).toBeGreaterThanOrEqual(22 * 0.85);
  });
  it("最後の行に 3 文字以上あるとき・小さくしても行が減らないときは、変えない", () => {
    expect(at("関係者から集めた意見と要望", true)).toBeUndefined();
    expect(at("題名", true)).toBeUndefined();
  });
  it("印の無い枠（会社のテンプレート）では変えない", () => {
    expect(at("申請業務の見直し案")).toBeUndefined();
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
