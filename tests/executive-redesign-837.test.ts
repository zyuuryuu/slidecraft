/**
 * executive-redesign-837.test.ts — #837: エグゼクティブ「Executive」の作り直し（カード型・チャコール＋金）。
 *
 *  - 30 枚以上・旧 13 枚が同じ順で先頭（同点時の選択と既存の受け皿を保つ）。
 *  - 紺（旧 0A1430 / 111C3D）を使わない（2026-12-19 オーナー指摘「濃い青の背景が多い」）。
 *  - 見出しの上に枠がある型（キッカー）でも、editorial / card で枠どうしが重ならない（#837 で実測した重なり）。
 */
import { describe, it, expect } from "vitest";
import { presetToSpec, EXECUTIVE_PRESET, PITCH_PRESET, type StylePreset } from "../src/engine/template-presets";
import type { LayoutPhDef } from "../src/engine/template-layout-library";

const OLD_13 = [
  "Title.1Title.Single", "Statement.1Message.Single", "Content.1Body.Single", "Content.1Body.Single+1Callout",
  "KPI.1Value.Single", "KPI.3Value.Equal", "Compare.2Option.Versus", "Process.3Step.Sequential", "Column.2Body.Equal",
  "Column.3Body.Equal", "Section.1Title.Single", "SectionNav.1TitleList.Single", "Closing.1Ask+1Decision",
];
const overlap = (a: LayoutPhDef, b: LayoutPhDef) =>
  a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;

describe("#837 Executive redesign", () => {
  it("keeps the old 13 layouts first, in order, and has 30+ in total", () => {
    expect(EXECUTIVE_PRESET.layouts.slice(0, 13)).toEqual(OLD_13);
    expect(EXECUTIVE_PRESET.layouts.length).toBeGreaterThanOrEqual(30);
    expect(EXECUTIVE_PRESET.chrome).toBe("card");
  });

  it("uses no navy background (charcoal + gold)", () => {
    const p = EXECUTIVE_PRESET.palette;
    expect([p.background, p.canvas]).not.toContain("0A1430");
    expect([p.background, p.canvas]).not.toContain("111C3D");
    expect(p.accent).toBe("E3A63A");
  });

  for (const chrome of ["editorial", "card"] as const) {
    it(`${chrome}: the kicker, title and subtitle of Content.1Body.Single+1Kicker do not overlap each other or the body`, () => {
      const spec = presetToSpec({ ...PITCH_PRESET, chrome, overrides: undefined, decos: undefined } as StylePreset);
      const l = spec.layouts.find((d) => d.name === "Content.1Body.Single+1Kicker")!;
      const phs = l.placeholders.filter((p) => p.type !== "sldNum");
      for (let i = 0; i < phs.length; i++) for (let j = i + 1; j < phs.length; j++) expect(overlap(phs[i], phs[j]), `${phs[i].name} × ${phs[j].name}`).toBe(false);
    });
  }
});
