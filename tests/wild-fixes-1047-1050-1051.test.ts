/**
 * wild-fixes-1047-1050-1051.test.ts — 公開テンプレート（#143）で見つかった 3 件。
 *
 *  - #1047: レイアウト名の `&#xA;`・`&amp;` を、読むときに元の文字へ戻す（改行は空白 1 つ）。前の表記で
 *    レイアウトを固定した原稿・.scft も、同じレイアウトに当たる。
 *  - #1050: 題名の枠を持つ候補があるとき、枠の無いレイアウトを表紙・章扉に選ばない。
 *  - #1051: 「テンプレートを強化」の KPI で、本文の文字が大きくても数字が大きい枠に入る。
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "fs";
import { join, resolve } from "path";
import JSZip from "jszip";
import { autoSelectLayout, findLayout, loadTemplate } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { readLayoutName } from "../src/engine/layout-name";
import { augmentAndVerify } from "../src/engine/layout-augment";
import { ALL_AUGMENT_STRUCTURES } from "../src/engine/layout-augment-structures";
import { detectGroups, kpiValueSlot } from "../src/engine/group-layout";
import { expandGroups, slideBindingPlan } from "../src/engine/group-binding";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { bundleProject, openProject } from "../src/engine/project-io";
import { WILD_DIR } from "../scripts/fetch-wild-corpus";

const fx = (n: string) => new Uint8Array(readFileSync(resolve(__dirname, "fixtures/templates", n)));
const TWIN = "Twin_Bunka93897601_TemplateOnly.pptx";
const LEGACY = "Dirty_Legacy43_TemplateOnly.pptx";

async function patched(bytes: Uint8Array, part: string, edit: (xml: string) => string): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes);
  const before = await zip.file(part)!.async("string");
  const after = edit(before);
  expect(after).not.toBe(before);
  zip.file(part, after);
  return zip.generateAsync({ type: "uint8array" });
}
const renamed = (bytes: Uint8Array, n: number, name: string) =>
  patched(bytes, `ppt/slideLayouts/slideLayout${n}.xml`, (x) => x.replace(/(<p:cSld\b[^>]*?\bname=")[^"]*"/, `$1${name}"`));

describe("#1047 レイアウト名の実体参照", () => {
  it("元の文字に戻し、改行は空白 1 つにする。実体参照の無い名前は変えない", () => {
    expect(readLayoutName("縦書きタイトルと&#xA;縦書きテキスト")).toBe("縦書きタイトルと 縦書きテキスト");
    expect(readLayoutName("A&#13;&#10;B")).toBe("A B");
    expect(readLayoutName("R&amp;D &lt;1&gt; &quot;x&quot; &apos;y&apos;")).toBe(`R&D <1> "x" 'y'`);
    expect(readLayoutName("&amp;#xA;")).toBe("&#xA;"); // 1 回だけ戻す
    expect(readLayoutName("&#x110000; &foo;")).toBe("&#x110000; &foo;"); // 文字にならないものはそのまま
    expect(readLayoutName("二つ  空白 & そのまま")).toBe("二つ  空白 & そのまま");
  });

  it("文化庁の教材の双子で、名前に実体参照が残らない", async () => {
    const names = (await loadTemplate(fx(TWIN))).layouts.map((l) => l.name);
    expect(names.filter((n) => /&#?\w+;|[\r\n]/.test(n))).toEqual([]);
    expect(names).toContain("字字字タイトルと 字字字字字字字");
  });

  it("前の表記で固定した原稿も同じレイアウトに当たり、書き戻しは今の名前になる", async () => {
    const tpl = await loadTemplate(await renamed(fx(LEGACY), 2, "R&amp;D&#xA;本文"));
    const catalog = buildCatalog(tpl);
    for (const pin of ["R&amp;D&#xA;本文", "R&D 本文"]) {
      const deck = parseMd(`# 表紙\n\n---\n\n<!-- slide: ${pin} -->\n# 本文\n\n- a`);
      expect(autoSelectLayout(deck.slides[1], 1, 2, catalog)).toBe("R&D 本文");
      expect(serializeMd(deck)).toContain("<!-- slide: R&D 本文 -->");
    }
  });

  it("前の表記で固定した .scft も同じレイアウトに当たる", async () => {
    const tpl = await loadTemplate(await renamed(fx(LEGACY), 2, "R&amp;D&#xA;本文"));
    const deck = parseMd("# 表紙\n\n---\n\n# 本文\n\n- a");
    deck.slides[1].layout = "R&amp;D&#xA;本文";
    const back = await openProject(await bundleProject(deck, tpl, { templateName: "t", savedAt: "" }));
    expect(findLayout(back.template, back.deck.slides[1].layout)?.index).toBe(2);
  });

  it("強化で足すレイアウトの名前も、書いて読み戻して同じ", async () => {
    const r = await augmentAndVerify(await renamed(fx(LEGACY), 2, "R&amp;D&#xA;本文"), { structures: ["columns-2"] });
    expect((await loadTemplate(r.bytes)).layouts.map((l) => l.name)).toContain("R&D 本文 +2Body");
  });
});

describe("#1050 表紙・章扉は題名の枠を持つレイアウトに入る", () => {
  it("文化庁の教材の双子で、表紙の題名が消えない", async () => {
    const tpl = await loadTemplate(fx(TWIN));
    const catalog = buildCatalog(tpl);
    const deck = parseMd("# 表紙\n\n---\n\n# 本文\n\n- a");
    const name = autoSelectLayout(deck.slides[0], 0, 2, catalog);
    expect(name).toBe("タイトル 字字字字");
    expect(slideBindingPlan(deck.slides[0], findLayout(tpl, name)!).unbound).toEqual([]);
  });

  it("章扉も同じ", async () => {
    // 1 番目の枠の無いレイアウトを「セクション」と名付ける
    const catalog = buildCatalog(await loadTemplate(await renamed(fx(TWIN), 1, "セクション用")));
    expect(catalog[0]).toMatchObject({ name: "セクション用", role: "section", hasTitle: false });
    const deck = parseMd("# 表紙\n\n---\n\n<!-- section -->\n# 第1章\n\n---\n\n# 本文\n\n- a");
    expect(autoSelectLayout(deck.slides[1], 1, 3, catalog)).toBe("セクション見出し");
  });
});

const KPI4 = "# 表紙\n\n---\n\n# 成果\n\n" + ["売上", "費用", "利益", "件数"].map((l, i) => `<!-- kpi -->\n### ${l}\n- ${i + 1}0%`).join("\n\n");

/** 強化した KPI 4 個で、数字がどの組でも一番大きい文字の枠に入るか。 */
async function expectNumbersInBigBoxes(source: Uint8Array) {
  const r = await augmentAndVerify(source, { structures: ALL_AUGMENT_STRUCTURES });
  const tpl = await loadTemplate(r.bytes);
  const slide = parseMd(KPI4).slides[1];
  const layout = findLayout(tpl, autoSelectLayout(slide, 1, 2, buildCatalog(tpl)))!;
  expect(layout.name).toMatch(/ \+4KPI$/);
  const size = new Map(layout.placeholders.map((p) => [p.idx, p.style.fontSize]));
  const cells = expandGroups(slide, layout);
  const shape = detectGroups(layout)!;
  shape.groups.forEach((g, i) => {
    const value = kpiValueSlot(shape, g, layout)!;
    const label = g.find((s) => s !== value)!;
    expect(cells.get(value.phIdx)!.paragraphs[0].segments[0].text).toBe(`${i + 1}0%`);
    expect(size.get(value.phIdx)! / size.get(label.phIdx)!).toBeGreaterThanOrEqual(1.5);
  });
}

describe("#1051 強化した KPI 4 個で、数字が大きい枠に入る", () => {
  // Dirty_Legacy43 の本文を、4:3 の古い標準（32pt）や、もっと大きい文字にしたもの
  for (const pt of [14, 24, 32, 44]) {
    it(`4:3・本文 ${pt}pt`, async () => {
      await expectNumbersInBigBoxes(await patched(fx(LEGACY), "ppt/slideLayouts/slideLayout2.xml", (x) => x.replace(/sz="1400"(?=><\/a:defRPr>)/, `sz="${pt}00" `)));
    });
  }
  it("前の版で強化したテンプレート（数字 28pt・項目名 24pt）でも、数字は上の枠に入る", async () => {
    const r = await augmentAndVerify(fx(LEGACY), { structures: ["kpi-4"] });
    const layout = (await loadTemplate(r.bytes)).layouts.find((l) => / \+4KPI$/.test(l.name))!;
    const slide = parseMd(KPI4).slides[1];
    const top = Math.min(...detectGroups(layout)!.groups[0].map((s) => s.y));
    for (const label of [24, 28]) {
      for (const p of layout.placeholders) if (p.type === "body") p.style.fontSize = p.style.y === top ? 28 : label;
      const cells = expandGroups(slide, layout);
      const value = detectGroups(layout)!.groups[0].find((s) => s.y === top)!;
      expect(cells.get(value.phIdx)!.paragraphs[0].segments[0].text).toBe("10%");
    }
  });

  const real = join(WILD_DIR, "bunka-94322601_01.pptx");
  it.skipIf(!existsSync(real))("手元の実物（文化庁の申請様式）", async () => {
    await expectNumbersInBigBoxes(new Uint8Array(readFileSync(real)));
  });
});
