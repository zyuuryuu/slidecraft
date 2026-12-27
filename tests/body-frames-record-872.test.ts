/**
 * body-frames-record-872.test.ts — #872: 本文倍率を掛ける枠を、大きさからの推測でなくテンプレの記録で決める。
 *
 * Executive（本文 20pt）では、倍率を掛けた後の本文 28pt と、もともと 28pt の引用枠が、大きさだけでは区別できない。
 * プリセットが倍率を掛けた枠を docProps/custom.xml に記録し、adjustTemplate はそれを読む。
 * プリセットとの一致（R8）は overflow-scale-hint-670.test.ts (a) が、引用を足した Executive の全レイアウトで検査する。
 */
import { describe, it, expect, beforeAll } from "vitest";
import JSZip from "jszip";
import { adjustTemplate } from "../src/engine/template-adjust";
import { BODY_FRAMES_PROP, readBodyFrames, withStyleDensityMeta } from "../src/engine/style-meta";
import { EXECUTIVE_PRESET, writePresetTemplate } from "../src/engine/template-presets";
import { loadTemplate, autoSelectLayout } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { bindContentByRole } from "../src/engine/placeholder-binding";
import { parseMd } from "../src/engine/md-parser";

const QUOTE = "Quote.1Message.Single+1Attribution";
const sizes = async (bytes: Uint8Array) => {
  const tpl = await loadTemplate(bytes);
  return (layout: string, ph: string) => tpl.layouts.find((l) => l.name === layout)!.placeholders.find((p) => p.name === ph)!.style!.fontSize;
};
/** custom.xml から枠の記録だけを抜いた＝v0.6.0 までのテンプレと同じメタ。 */
const withoutRecord = (bytes: Uint8Array) => withStyleDensityMeta(bytes, EXECUTIVE_PRESET.density);

let bytes: Uint8Array;
beforeAll(async () => {
  bytes = await writePresetTemplate(EXECUTIVE_PRESET);
});

describe("#872 本文倍率を掛ける枠の記録", () => {
  it("全レイアウトの記録があり、引用枠は入らず、本文の枠は入る", async () => {
    const frames = (await readBodyFrames(await JSZip.loadAsync(bytes)))!;
    expect([...frames.keys()]).toEqual(EXECUTIVE_PRESET.layouts);
    expect([...frames.get(QUOTE)!]).toEqual(["2"]); // 発言者だけ
    expect(frames.get("Content.1Body.Single")!.has("1")).toBe(true);
    expect(frames.get("KPI.3Value.Equal")!.has("1")).toBe(false); // 大数字
  });

  it("本文 0.9 倍で引用文の大きさは変わらず、本文と発言者は縮む", async () => {
    const before = await sizes(bytes);
    const after = await sizes(await adjustTemplate(bytes, { scale: { body: 0.9 } }));
    expect(after(QUOTE, "Quote.Center")).toBe(before(QUOTE, "Quote.Center"));
    expect(after(QUOTE, "Attribution.Bottom")).toBeLessThan(before(QUOTE, "Attribution.Bottom"));
    expect(after("Content.1Body.Single", "Body.Center")).toBe(18);
  });

  it("拡大した派生をもう一度調整しても、同じ枠に掛かる（大きさの上限を超えた本文も追従する）", async () => {
    const bigger = await adjustTemplate(bytes, { scale: { body: 1.6 } });
    const again = await sizes(await adjustTemplate(bigger, { scale: { body: 0.5 } }));
    expect((await sizes(bigger))("Content.1Body.Single", "Body.Center")).toBe(32);
    expect(again("Content.1Body.Single", "Body.Center")).toBe(16);
    expect(again(QUOTE, "Quote.Center")).toBe((await sizes(bytes))(QUOTE, "Quote.Center"));
  });

  it("記録の無いテンプレ（v0.6.0 まで）と、記録に無いレイアウトは、従来どおり大きさの上限で決める", async () => {
    const old = await sizes(await adjustTemplate(await withoutRecord(bytes), { scale: { body: 0.9 } }));
    expect(old("Content.1Body.Single", "Body.Center")).toBe(18);
    expect(old("KPI.3Value.Equal", "Value1")).toBe((await sizes(bytes))("KPI.3Value.Equal", "Value1"));
    const partial = await sizes(await adjustTemplate(
      await withStyleDensityMeta(bytes, EXECUTIVE_PRESET.density, { [QUOTE]: ["2"] }), { scale: { body: 0.9 } }));
    expect(partial("Content.1Body.Single", "Body.Center")).toBe(18);
    expect(partial(QUOTE, "Quote.Center")).toBe((await sizes(bytes))(QUOTE, "Quote.Center"));
  });

  it("壊れた記録は無視する", async () => {
    const z = new JSZip();
    z.file("docProps/custom.xml", `<Properties><property name="${BODY_FRAMES_PROP}"><vt:lpwstr>{"A":[1]}</vt:lpwstr></property></Properties>`);
    expect(await readBodyFrames(z)).toBeUndefined();
  });

  it("Executive の引用スライドは引用レイアウトに入り、引用文と発言者がそれぞれの枠に入る", async () => {
    const tpl = await loadTemplate(bytes);
    const deck = parseMd("# 表紙\n\n---\n\n<!-- quote -->\n# 現場の声\n\n「半日で終わった。」\n\n— 所長\n\n---\n\n# 次へ\n\n- 本文");
    expect(autoSelectLayout(deck.slides[1], 1, 3, buildCatalog(tpl))).toBe(QUOTE);
    const bound = bindContentByRole(deck.slides[1], tpl.layouts.find((l) => l.name === QUOTE)!.placeholders);
    const text = (idx: string) => bound.get(idx)?.paragraphs.map((p) => p.segments.map((x) => x.text).join("")).join("");
    expect([text("1"), text("2")]).toEqual(["「半日で終わった。」", "— 所長"]);
  });
});
