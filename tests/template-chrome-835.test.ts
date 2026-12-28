/**
 * template-chrome-835.test.ts — #835（#822 の土台）: 生成元の「デザインの型」（chrome）と楕円の装飾。
 *
 *  (a) 楕円: LayoutDecoDef.shape="ellipse" は PPTX の prstGeom ellipse になり、loadTemplate（プレビューの読み口）
 *      でも prst "ellipse" として読める（R8: 書く側と読む側の一致）。
 *  (b) chrome 未指定（＝"band"）なら presetToSpec の出力は従来と同一（既存プリセットの bytes 不変）。
 *  (c) editorial / sidebar / card: 生成テンプレは health ok・レイアウト名と役割と本文枠の数は band と同じ・
 *      本文系の枠はスライド内に収まり、見出し枠と重ならない。型ごとの体裁（帯の有無・色帯・カード）を確認。
 *  (d) 受け入れ: samples/manuscript-05-sales-pitch.md を Pitch の各型で取り込むと、自動選択は band と同じで、
 *      warn 以上の診断も band と同じ（型の切り替えで内容が消えたり選択が変わったりしない）。
 */
import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { writeTemplate, SLIDE_W } from "../src/engine/template-writer";
import { PITCH_PRESET, EXECUTIVE_PRESET, presetToSpec, type StylePreset } from "../src/engine/template-presets";
import { applyChrome, CHROMES, type Chrome } from "../src/engine/template-chrome";
import { BUILTIN_LAYOUTS, DECO_SHAPES, type LayoutDef } from "../src/engine/template-layout-library";
import { loadTemplate } from "../src/engine/template-loader";
import { buildCatalog, assessTemplateHealth } from "../src/engine/template-catalog";
import { autoSelectLayout } from "../src/engine/template-loader";
import { readFileSync } from "fs";
import { resolve } from "path";
import * as S from "../src/mcp/session";
import { writePresetTemplate } from "../src/engine/template-presets";

const SLIDE_H = 7.5;
const byName = (n: string) => BUILTIN_LAYOUTS.find((d) => d.name === n)!;
const isHeader = (n: string) => n === "SlideTitle.Header" || n === "SlideSubtitle.Header";

describe("(a) shaped decorations", () => {
  it("every DECO_SHAPES entry is written as its prstGeom and read back as the same prst (the preview draws it)", async () => {
    const def: LayoutDef = { ...byName("Title.1Title.Single"), decos: DECO_SHAPES.map((shape, i) => ({ x: i, y: 6, w: 0.8, h: 0.8, color: "accent" as const, shape })) };
    const tpl = await loadTemplate(await writeTemplate({ ...presetToSpec(PITCH_PRESET), layouts: [def] }));
    expect(tpl.layouts[0].decorations.map((d) => d.prst).filter(Boolean)).toEqual([...DECO_SHAPES]);
  });

  it("writes prstGeom ellipse and loadTemplate reads it back as prst ellipse", async () => {
    const def: LayoutDef = { ...byName("Title.1Title.Single"), decos: [{ x: 9, y: -1, w: 5, h: 5, color: "accent", shape: "ellipse" }] };
    const spec = { ...presetToSpec(PITCH_PRESET), layouts: [def] };
    const bytes = await writeTemplate(spec);
    const xml = await (await JSZip.loadAsync(bytes)).file("ppt/slideLayouts/slideLayout1.xml")!.async("string");
    expect(xml).toContain(`<a:prstGeom prst="ellipse">`);
    const tpl = await loadTemplate(bytes);
    const ell = tpl.layouts[0].decorations.filter((d) => d.prst === "ellipse");
    expect(ell).toHaveLength(1);
    expect(ell[0].color.toUpperCase()).toBe(PITCH_PRESET.palette.accent);
  });
});

describe("(b) band (default) is the identity", () => {
  it("applyChrome(def, 'band') returns the input; presetToSpec without chrome is unchanged", () => {
    for (const d of BUILTIN_LAYOUTS) expect(applyChrome(d, "band")).toBe(d);
    expect(presetToSpec({ ...EXECUTIVE_PRESET, chrome: "band" } as StylePreset)).toEqual(presetToSpec({ ...EXECUTIVE_PRESET, chrome: undefined } as StylePreset));
  });
});

describe("(c) editorial / sidebar / card", () => {
  const others = CHROMES.filter((c): c is Exclude<Chrome, "band"> => c !== "band");
  it("CHROMES lists the four types", () => {
    expect([...CHROMES]).toEqual(["band", "editorial", "sidebar", "card"]);
  });

  for (const chrome of others) {
    for (const base of [PITCH_PRESET, EXECUTIVE_PRESET]) {
      it(`${chrome} × ${base.name}: health ok, same names/roles/body counts as band, boxes inside the slide`, async () => {
        const band = buildCatalog(await loadTemplate(await writeTemplate(presetToSpec(base))));
        // 枠の上書きは、そのプリセット自身の型の座標で書いてある（#872 の引用など）ので、別の型には掛けない。
        const spec = presetToSpec({ ...base, chrome, overrides: chrome === base.chrome ? base.overrides : undefined } as StylePreset);
        const tpl = await loadTemplate(await writeTemplate(spec));
        const cat = buildCatalog(tpl);
        expect(assessTemplateHealth(cat).status).toBe("ok");
        const shape = (e: (typeof cat)[number]) => [e.name, e.role, e.bodyCount, e.groupKind, e.groupCount];
        expect(cat.map(shape)).toEqual(band.map(shape));
        for (const def of spec.layouts!) {
          for (const p of def.placeholders) {
            expect({ l: def.name, p: p.name, in: p.x >= -0.001 && p.y >= -0.001 && p.x + p.w <= SLIDE_W + 0.001 && p.y + p.h <= SLIDE_H + 0.001 })
              .toEqual({ l: def.name, p: p.name, in: true });
          }
          if (def.family !== "light") continue;
          const title = def.placeholders.find((p) => p.name === "SlideTitle.Header");
          if (!title) continue;
          for (const p of def.placeholders.filter((q) => !isHeader(q.name) && q.type !== "sldNum" && q.y >= 1.3)) {
            const overlap = p.x < title.x + title.w && title.x < p.x + p.w && p.y < title.y + title.h && title.y < p.y + p.h;
            expect({ l: def.name, p: p.name, overlap }).toEqual({ l: def.name, p: p.name, overlap: false });
          }
        }
      });
    }
  }

  it("editorial: no full-width header band; the title is dark text on the canvas with an accent rule under it", () => {
    const def = applyChrome(byName("Column.2Body.Equal"), "editorial");
    expect(def.noBand).toBe(true);
    const title = def.placeholders.find((p) => p.name === "SlideTitle.Header")!;
    expect(title.color).toBe("bodyText");
    expect(def.decos!.some((d) => d.color === "accent" && d.y > title.y && d.w < 1)).toBe(true);
  });

  it("sidebar: a full-height colored panel on the left holds the title; bodies start right of it", () => {
    const def = applyChrome(byName("Column.2Body.Equal"), "sidebar");
    const panel = def.decos!.find((d) => d.x === 0 && d.y === 0 && d.h === SLIDE_H)!;
    expect(panel.color).toBe("background");
    const title = def.placeholders.find((p) => p.name === "SlideTitle.Header")!;
    expect(title.x + title.w).toBeLessThanOrEqual(panel.w);
    for (const p of def.placeholders.filter((q) => q.name.startsWith("Body"))) expect(p.x).toBeGreaterThanOrEqual(panel.w);
  });

  it("card: the slide ground is `background` and each column of content sits on its own rounded card", () => {
    const def = applyChrome(byName("Column.2Body.Equal"), "card");
    expect(def.bg).toBe("background");
    const cards = def.decos!.filter((d) => d.color === "canvas" && d.radius);
    expect(cards).toHaveLength(2);
    for (const p of def.placeholders.filter((q) => q.name.startsWith("Body"))) {
      expect(cards.some((c) => c.x <= p.x && c.y <= p.y && c.x + c.w >= p.x + p.w && c.y + c.h >= p.y + p.h)).toBe(true);
    }
  });

  it("dark-family layouts (cover, section, closing) are not changed by any chrome", () => {
    for (const c of CHROMES) expect(applyChrome(byName("Title.1Title.Single"), c)).toBe(byName("Title.1Title.Single"));
  });
});

describe("(d) acceptance: the sales-pitch sample picks the same layouts with the same warnings under every chrome", () => {
  const md = readFileSync(resolve(__dirname, "../samples/manuscript-05-sales-pitch.md"), "utf8");
  async function run(chrome: Chrome) {
    const s = S.createSession();
    // 型だけを比べる: レイアウトの部分集合は #595 当時の Pitch 16 枚に固定（#838 で増えた分の選択の変化を混ぜない）。
    await S.newProject(s, await writePresetTemplate({ ...PITCH_PRESET, layouts: PITCH_PRESET.layouts.slice(0, 16), overrides: undefined, decos: undefined, chrome } as StylePreset), md);
    const deck = S.getDeck(s);
    const cat = S.entriesAndBudget(s).entries;
    return {
      picks: deck.slides.map((sl, i) => autoSelectLayout(sl, i, deck.slides.length, cat)),
      warns: S.getDiagnostics(s).issues.filter((d) => d.level !== "info").map((d) => `${d.slideIndex}:${d.id}`).sort(),
    };
  }
  it("editorial / sidebar / card == band", async () => {
    const band = await run("band");
    for (const c of ["editorial", "sidebar", "card"] as const) expect({ c, ...(await run(c)) }).toEqual({ c, ...band });
  });
});
