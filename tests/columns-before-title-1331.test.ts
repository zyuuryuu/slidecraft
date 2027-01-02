/**
 * columns-before-title-1331.test.ts — on a slide in columns, the lines written before the `#` title vanished with no
 * notice. They are read as if they stood after it: rows go to their places, a loose sentence is reported.
 */
import { describe, it, expect } from "vitest";
import { parseMdReport } from "../src/engine/md-parser";

const COLS = "<!-- col -->\n- あ\n\n<!-- col -->\n- い";
const read = (md: string) => {
  const { deck, notices } = parseMdReport(md);
  const slide = deck.slides[0];
  const text = (idx: string) => slide.placeholders.find((p) => p.idx === idx)?.paragraphs.map((p) => p.segments.map((s) => s.text).join("")).join("/");
  return { slide, text, notices };
};

describe("#1331 lines before the title of a slide in columns", () => {
  it("rows take their places and a loose sentence is reported once", () => {
    const { text, notices } = read(`この棚は仮置きです。\nSource: 架空の台帳\nKicker: 倉庫\n# 棚の一覧\n\n${COLS}`);
    expect([text("15"), text("1"), text("2"), text("source"), text("kicker")]).toEqual(["棚の一覧", "あ", "い", "架空の台帳", "倉庫"]);
    expect(notices).toEqual([{ slideIndex: 0, kind: "pre-separator-dropped", detail: "col" }]);
  });

  it("a whole column written before the title is kept", () => {
    const { text, notices } = read("<!-- col -->\n- あ\n\n# 棚の一覧\n\n<!-- col -->\n- い");
    expect([text("15"), text("1"), text("2")]).toEqual(["棚の一覧", "あ", "い"]);
    expect(notices).toEqual([]);
  });

  it("an image before the title stays the slide's image", () => {
    const { slide } = read(`![棚](data:image/png;base64,AAAA){behind=1}\n# 棚の一覧\n\n${COLS}`);
    expect(slide.image?.behind).toBe(true);
  });

  it("a `#` inside a fence is not the title", () => {
    const { slide, text } = read("<!-- col -->\n- あ\n\n<!-- col -->\n```python\n# 数える\nn = 1\n```");
    expect([text("15"), text("1")]).toEqual([undefined, "あ"]);
    expect(slide.code?.content ?? text("2")).toContain("数える");
  });

  it("#1137 a marker right before the title still opens the first column, and a plain slide reads the same", () => {
    const early = read("<!-- col -->\n# 棚の一覧\n- あ\n\n<!-- col -->\n- い");
    const plain = read(`# 棚の一覧\n\n${COLS}`);
    for (const { text, notices } of [early, plain]) {
      expect([text("15"), text("1"), text("2"), text("3")]).toEqual(["棚の一覧", "あ", "い", undefined]);
      expect(notices).toEqual([]);
    }
  });
});
