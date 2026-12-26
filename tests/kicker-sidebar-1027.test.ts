/**
 * kicker-sidebar-1027.test.ts — #1027: 左の色帯に見出しを置く型（Pitch・マガジン）で、`Kicker:` の行を帯の中、
 * 見出しの線の上に置く。文字と帯の色の比は template-gradient-contrast.test.ts が全レイアウトで検査する
 * （枠の中心が帯の中に入るので、帯の色との比で測られる）。
 */
import { describe, it, expect } from "vitest";
import { MAGAZINE_PRESET, PITCH_PRESET, presetToSpec } from "../src/engine/template-presets";

describe.each([PITCH_PRESET, MAGAZINE_PRESET])("#1027 $name", (preset) => {
  const def = presetToSpec(preset).layouts!.find((l) => l.name === "Content.1Body.Single+1Kicker")!;
  const at = (n: string) => def.placeholders.find((p) => p.name === n)!;

  it("キッカーは帯の幅の中にあり、線・見出しと重ならず、左端がそろう", () => {
    const panel = def.decos!.find((d) => d.kind === "panel")!;
    const rule = def.decos!.find((d) => d.color === "accent" && d.x < panel.w)!;
    const k = at("Kicker.Top"), title = at("SlideTitle.Header");
    expect(k.x).toBe(title.x);
    expect(k.x + k.w).toBeLessThanOrEqual(panel.w);
    expect(k.y + k.h).toBeLessThanOrEqual(rule.y);
    expect(rule.y + rule.h).toBeLessThanOrEqual(title.y);
    expect(rule.y - (k.y + k.h)).toBeLessThan(0.1); // 線のすぐ上
    expect(k.anchor).toBe("b"); // 2 行になったら上へ伸びる
  });
});
