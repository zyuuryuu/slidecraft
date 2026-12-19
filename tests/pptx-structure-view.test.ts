/**
 * #830 の 1: PPTX golden（書き出した slide XML の sha256 を固定するスナップショット）が落ちたとき、
 * 「どの図形がどう変わったか」を文字で読めるようにする補助ビュー pptxStructureView のテスト。
 * golden の判定（sha 一致）はそのまま、隣にこのビューのスナップショットを置き、差分を vitest の行差分で見せる。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { pptxStructureView } from "./pptx-structure-view";

const FIXTURE = resolve(__dirname, "fixtures/templates/マーケ_Campaign_全レイアウト見本.pptx");

/** Move one shape of slide 1 by rewriting its first <a:off y>. */
async function shifted(bytes: Uint8Array): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes);
  const xml = await zip.file("ppt/slides/slide1.xml")!.async("string");
  const moved = xml.replace(/(<a:off x="\d+" y=")(\d+)(")/, (_m, a: string, y: string, c: string) => `${a}${Number(y) + 914400}${c}`);
  expect(moved).not.toBe(xml);
  zip.file("ppt/slides/slide1.xml", moved);
  return zip.generateAsync({ type: "uint8array" });
}

describe("pptxStructureView", () => {
  it("is one line per shape with box (inches), sizes and text, per slide", () => {
    const view = pptxStructureView(readFileSync(FIXTURE));
    const lines = view.split("\n");
    expect(lines[0]).toMatch(/^deck 13\.33x7\.5in, \d+ slides$/);
    expect(lines.some((l) => /^s1 layout="/.test(l))).toBe(true);
    expect(lines.some((l) => /^ {2}\w+ #\d+.* @[\d.-]+,[\d.-]+ [\d.]+x[\d.]+/.test(l))).toBe(true);
  });

  it("a moved shape changes exactly one line of the view (so a failing golden reads as that move)", async () => {
    const bytes = readFileSync(FIXTURE);
    const before = pptxStructureView(bytes).split("\n");
    const after = pptxStructureView(await shifted(bytes)).split("\n");
    expect(after).toHaveLength(before.length);
    const changed = before.map((l, i) => [l, after[i]]).filter(([a, b]) => a !== b);
    expect(changed).toHaveLength(1);
    const [a, b] = changed[0];
    expect(a.replace(/@[^ ]+/, "")).toBe(b.replace(/@[^ ]+/, "")); // same shape, only the position moved
  });

  it("can be limited to the slides a golden covers", () => {
    const view = pptxStructureView(readFileSync(FIXTURE), [2]);
    expect(view).toMatch(/^s2 layout=/m);
    expect(view).not.toMatch(/^s1 layout=/m);
  });
});
