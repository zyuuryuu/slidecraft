/** 日本語変換を確定する Enter で送らない。WebKit（macOS 版）は isComposing=false・keyCode=229 で届ける（ime.ts）。 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { isImeKey } from "../src/components/ime";

const key = (k: { isComposing: boolean; keyCode: number }) => isImeKey(k as KeyboardEvent);
const tsx = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? tsx(p) : p.endsWith(".tsx") ? [p] : []; });

describe("isImeKey", () => {
  it("変換中（Chromium）と、変換を確定する Enter（WebKit）を IME のキーとみなし、ふつうの Enter は通す", () => {
    expect(key({ isComposing: true, keyCode: 229 })).toBe(true);
    expect(key({ isComposing: false, keyCode: 229 })).toBe(true);
    expect(key({ isComposing: false, keyCode: 13 })).toBe(false);
  });

  it("Enter を扱う入力欄は isImeKey を通す（⌘/Ctrl+Enter は変換の確定に使わないので対象外）", () => {
    const offenders = tsx(resolve(__dirname, "../src")).filter((f) => {
      const s = readFileSync(f, "utf8");
      const plain = s.split("\n").filter((l) => /key === "Enter"/.test(l) && !/metaKey|ctrlKey/.test(l));
      return plain.length > 0 && !s.includes("isImeKey(");
    });
    expect(offenders).toEqual([]);
  });
});
