/**
 * takeaway-columns-1266.test.ts — 列が 2 つ以上あるスライドに副題と `Takeaway:` の両方を書いたとき、結論の行は 1 つ目の列に
 * 入らず、列の外の 1 行になる。ほかの文字と重ならず、枠の外にも出ない。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { autoSelectLayout } from "../src/engine/template-loader";
import { drawnSlide } from "../src/engine/group-draw";
import { slideBindingPlan } from "../src/engine/group-binding";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { rescueMessage } from "../src/engine/field-rescue";
import { parseMd } from "../src/engine/md-parser";
import { generatePptx } from "../src/engine/placeholder-filler";
import { contrastRatio } from "../src/engine/contrast";
import type { SlideIR } from "../src/engine/slide-schema";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx"));
const load = (dir: string, f: string) => loadTemplate(new Uint8Array(readFileSync(resolve(dir, f))));
const SHORT = "入力と確認を自動にすれば、月 40 時間が空く";
const LONG = "入力と確認を自動にすれば月に 40 時間が空き、その時間を問い合わせの対応と新しい担当者の教育に回せるので、来期の増員は 1 名で足りる見込みです";
const items = (mark: string, n: number) => Array.from({ length: n }, (_, i) => `<!-- ${mark} -->\n### 見出し${i + 1}\n- 中身${i + 1}`).join("\n\n");
const slideOf = (body: string, conclusion = SHORT, sub = "> 経理部への聞き取り\n\n", pin = ""): SlideIR => parseMd(`${pin}# 現場の負担\n\n${sub}${body}\n\nTakeaway: ${conclusion}`).slides[0];

const layoutFor = (t: TemplateData, s: SlideIR) => findSlideLayout(t, s, autoSelectLayout(s, 1, 3, buildCatalog(t)))!;
const planOf = (t: TemplateData, s: SlideIR) => { const l = layoutFor(t, s); return { l, plan: slideBindingPlan(drawnSlide(s, l), l) }; };
type Rect = { x: number; y: number; w: number; h: number };
const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;

/** 結論が列の外の 1 行になり、何にも重ならない。 */
function expectOutside(t: TemplateData, s: SlideIR, note: string): void {
  const { l, plan } = planOf(t, s);
  const callout = s.placeholders.find((p) => p.idx === "callout")!;
  const slot = plan.assignments.find((a) => a.content.content === callout);
  if (slot) return; // 専用の枠があるレイアウト
  expect(plan.rescued?.find((r) => r.kind === "callout")?.via, note).toBe("band");
  const { rect } = l.takeawayBand!;
  expect(rect.y + rect.h, note).toBeLessThanOrEqual(7.06);
  for (const a of plan.assignments) {
    const box = l.placeholders.find((p) => p.idx === a.placeholder.idx)!.style;
    const panels = [...(l.slidePanels ?? []), ...l.decorations.filter((d) => d.panelXml)];
    if (panels.some((d) => overlap(d, box))) continue; // 面の中の枠は、面と比べる
    expect(overlap(rect, box), `${note}: ${a.placeholder.name}`).toBe(false);
  }
  for (const d of [...(l.slidePanels ?? []), ...l.decorations]) expect(overlap(rect, d), `${note}: 図形`).toBe(false);
}

describe.each(FILES)("%s", (file) => {
  it("副題と結論の両方があっても、結論は列の外", async () => {
    const t = await load(DIR, file);
    for (const [mark, n] of [["card", 2], ["card", 3], ["col", 2], ["col", 3], ["compare", 2], ["step", 3], ["kpi", 3]] as const) {
      expectOutside(t, slideOf(items(mark, n)), `${mark} ${n}`);
    }
    expectOutside(t, slideOf(items("card", 3), LONG), "card 3 長い結論");
    expectOutside(t, slideOf(items("compare", 2), SHORT, "> 経理部への聞き取り\n\n", "<!-- slide: Compare.2Option.Versus -->\n"), "比較");
  });

  it("副題の無い列のスライドは、これまでどおり副題の場所", async () => {
    const t = await load(DIR, file);
    const s = slideOf(items("col", 2), SHORT, "");
    const { l } = planOf(t, s);
    const sub = t.layouts.find((x) => x.name === l.name)!.placeholders.find((p) => /Subtitle/.test(p.name))!.style;
    expect([l.takeawayBand!.rect.x, l.takeawayBand!.rect.y]).toEqual([sub.x, sub.y]);
  });

  it("カード・比較・数字・手順は、副題が無くても結論を箱の下に置く（専用の帯があればそこ）", async () => {
    const t = await load(DIR, file);
    for (const [mark, n] of [["card", 3], ["compare", 2], ["kpi", 3], ["step", 3]] as const) {
      const s = slideOf(items(mark, n), SHORT, "");
      const { l, plan } = planOf(t, s);
      expectOutside(t, s, `${mark} ${n}`);
      const slot = plan.assignments.find((a) => a.content.content === s.placeholders.find((p) => p.idx === "callout"))?.placeholder;
      const y = slot ? l.placeholders.find((p) => p.idx === slot.idx)!.style.y : l.takeawayBand!.rect.y;
      expect(y, `${mark} ${n}`).toBeGreaterThan(4);
      if (!slot) for (const d of l.slidePanels ?? l.decorations.filter((x) => x.panelXml)) expect(y, `${mark} ${n}`).toBeGreaterThanOrEqual(d.y + d.h);
    }
  });

  it("書き出した 1 つ目の列に結論が入らない", async () => {
    const t = await load(DIR, file);
    const deck = { slides: [slideOf(items("col", 3))] } as Parameters<typeof generatePptx>[0];
    const xml = await (await JSZip.loadAsync(await generatePptx(deck, t))).file("ppt/slides/slide1.xml")!.async("string");
    const holding = xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g)!.filter((sp) => sp.includes("時間が空く"));
    expect(holding).toHaveLength(1);
    expect(holding[0]).toContain('name="FieldNote"');
  });
});

describe("色と、置けないとき", () => {
  it("横の帯に題名があるテンプレートでも、地の上で読める色", async () => {
    const t = await load(DIR, FILES.find((f) => f.includes("Pitch"))!);
    const s = slideOf(items("compare", 2), SHORT, "> 経理部への聞き取り\n\n", "<!-- slide: Compare.2Option.Versus -->\n");
    expect(contrastRatio(planOf(t, s).l.takeawayBand!.color, "FFFFFF")).toBeGreaterThan(4.5);
  });

  it("列の外に空きが無い長い結論は、1 つ目の列に入ることを知らせる", async () => {
    const t = await load(DIR, FILES.find((f) => f.includes("Executive"))!);
    const { l, plan } = planOf(t, slideOf(items("col", 2), LONG));
    const r = plan.rescued!.find((x) => x.kind === "callout")!;
    expect(r.via).toBe("body-head");
    expect(rescueMessage(r, l.name)).toContain("1 つ目の列");
  });

  it("副題の枠が無い会社のテンプレートでも、副題の行と重ならない", async () => {
    const dir = resolve(__dirname, "fixtures/templates");
    for (const f of readdirSync(dir).filter((x) => x.endsWith("旧手作り_TemplateOnly.pptx") && !x.includes("公文書"))) {
      const t = await load(dir, f);
      const { l } = planOf(t, slideOf(items("col", 2)));
      const sub = l.subtitleBand && "rect" in l.subtitleBand ? l.subtitleBand.rect : undefined;
      expect(sub, f).toBeDefined();
      expect(l.takeawayBand, f).toBeDefined();
      expect(overlap(sub!, l.takeawayBand!.rect), f).toBe(false);
    }
  });
});
