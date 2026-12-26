/** bullet-display.test.ts — the generated form's `• ` list box: what is typed ⇄ the bare lines, and the caret. */
import { describe, it, expect } from "vitest";
import { readBullets, showBullets } from "../src/components/bullet-display";

/** `|` marks the caret. */
const type = (raw: string) => {
  const r = readBullets(raw.replace("|", ""), raw.indexOf("|"));
  const s = showBullets(r.value);
  return s.slice(0, r.caret) + "|" + s.slice(r.caret);
};
describe("bullet box", () => {
  it("shows and reads back the same lines (nested, empty)", () => {
    for (const v of ["a\nb", "a\n  子\n\nb", ""]) expect(readBullets(showBullets(v), 0).value).toBe(v);
  });
  it("typing inside a line leaves the caret alone", () => {
    expect(type("• ab|\n• c")).toBe("• ab|\n• c");
    expect(type("• a\n  • 子|")).toBe("• a\n  • 子|");
  });
  it("Enter opens a marked line; a pasted line is marked too", () => {
    expect(type("• ab\n|")).toBe("• ab\n• |");
    expect(type("• a\n|b\n• c")).toBe("• a\n• |b\n• c");
    expect(type("• a\nb\nc|")).toBe("• a\n• b\n• c|");
  });
  it("Backspace after the mark joins the line to the one above", () => {
    expect(type("• ab\n•|cd\n• e")).toBe("• ab|cd\n• e");
  });
  it("a first line whose mark was deleted keeps its text", () => {
    expect(type("|ab")).toBe("• |ab");
    expect(type("•|ab")).toBe("• |ab");
  });
});
