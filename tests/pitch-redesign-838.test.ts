/**
 * pitch-redesign-838.test.ts — #838: セールスピッチ「Pitch」の作り直し（サイドバー＋ワイン色・35 レイアウト）。
 *
 *  - StylePreset.overrides（レイアウト単位の上書き）が効き、存在しない枠名は黙って捨てずに投げる。
 *  - 表紙のタイトル枠が右の平行四辺形（斜めの帯）と重ならない。
 *  - サイドバーで横幅が縮んでも KPI の値は 40pt 以上（#695）。
 *  - 全レイアウトに本文の置き場がある（表が描かれない Compare.1Matrix.Single を入れない）。
 */
import { describe, it, expect } from "vitest";
import { presetToSpec, PITCH_PRESET, type StylePreset } from "../src/engine/template-presets";
import { PRESET_ARTIFACTS } from "../scripts/gen-preset-templates";

const PRESETS_WITH_FULLBLEED = () => PRESET_ARTIFACTS.map((a) => a.preset).filter((p) => p.layouts.includes("Image.FullBleed+1Caption"));

const spec = presetToSpec(PITCH_PRESET);
const layout = (name: string) => {
  const l = spec.layouts.find((d) => d.name === name);
  if (!l) throw new Error(`no layout ${name}`);
  return l;
};

describe("#838 Pitch redesign", () => {
  it("has 30+ layouts, all with a content placeholder below the header", () => {
    expect(spec.layouts.length).toBeGreaterThanOrEqual(30);
    const hasSlot = (p: { type: string; name: string; y: number }) =>
      p.type.toLowerCase().includes("title") || (p.type !== "sldNum" && !p.name.includes(".Header") && p.y >= 1.0);
    const empty = spec.layouts.filter((l) => !l.placeholders.some(hasSlot));
    expect(empty.map((l) => l.name)).toEqual([]);
    expect(PITCH_PRESET.layouts).not.toContain("Compare.1Matrix.Single");
  });

  it("overrides are applied to the named placeholder", () => {
    const t = layout("Title.1Title.Single").placeholders.find((p) => p.name === "Title.Center")!;
    expect(t).toMatchObject({ w: 7.0, y: 2.05, h: 1.9, fontSize: 36 });
    expect(layout("Section.1Title.Single").bg).toBe("accent");
  });

  it("an override naming a missing placeholder throws (no silent drop)", () => {
    const bad = { ...PITCH_PRESET, overrides: { "Title.1Title.Single": { placeholders: { "Nope.X": { w: 1 } } } } } as StylePreset;
    expect(() => presetToSpec(bad)).toThrow(/has no placeholder "Nope.X"/);
  });

  it("cover text stays left of the slanted band", () => {
    const cover = layout("Title.1Title.Single");
    const band = cover.decos!.find((d) => d.shape === "parallelogram")!;
    const slant = 0.25 * Math.min(band.w, band.h); // prstGeom parallelogram の adj 既定 25000
    const leftEdgeAt = (y: number) => band.x + slant * (1 - y / band.h); // 上辺ほど右へずれる
    for (const p of cover.placeholders) expect(p.x + p.w, p.name).toBeLessThanOrEqual(leftEdgeAt(p.y + p.h));
  });

  it("KPI values stay at 40pt or more in the narrower sidebar content area (#695)", () => {
    for (const l of spec.layouts.filter((d) => d.name.startsWith("KPI."))) {
      for (const p of l.placeholders.filter((q) => /^Value\d*\./.test(q.name))) expect(p.fontSize, `${l.name} ${p.name}`).toBeGreaterThanOrEqual(40);
    }
  });
});

describe("#838 全面画像のキャプションが読める（全プリセット）", () => {
  // Image.FullBleed+1Caption は地＝titleText・文字＝canvas で、Campaign（titleText が墨）向けに作られていた。
  // titleText が白のプリセット（Pitch 等）では白地に白文字になり、キャプションの帯（#715 の scrim は地の色）も白になる。
  const lum = (hex: string) => {
    const c = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const preset of PRESETS_WITH_FULLBLEED()) {
    it(`${preset.name}: キャプションの文字と地の比が 4.5:1 以上`, () => {
      const l = presetToSpec(preset).layouts.find((d) => d.name === "Image.FullBleed+1Caption")!;
      const bg = preset.palette[l.bg ?? "background"];
      const cap = l.placeholders.find((p) => p.name === "Caption.BottomLeft")!;
      expect(ratio(preset.palette[cap.color], bg)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
