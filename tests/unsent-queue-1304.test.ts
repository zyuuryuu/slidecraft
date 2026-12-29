/** unsent-queue-1304.test.ts — 共有中に打った文字は、ホストが受け取るまで手元に残る（#1304）。 */
import { describe, expect, it } from "vitest";
import { parseMd } from "../src/engine/md-parser";
import { deckTitle } from "../src/engine/md-serializer";
import type { DeckIR } from "../src/engine/slide-schema";
import { MAX_TRIES, UnsentQueue, type Sent } from "../src/components/unsent-queue";

const deck = (...titles: string[]) => parseMd(titles.map((t) => `# ${t}`).join("\n\n---\n\n"));
const titles = (d: DeckIR) => d.slides.map((s) => deckTitle({ slides: [s] } as never));
const slide = (title: string) => deck(title).slides[0];
/** 1 枚目に「人」と打ったところ。 */
function typed(d = deck("一", "二"), index = 0) {
  const q = new UnsentQueue();
  q.put("D", index, slide("人"), d.slides[index], d.slides.length);
  return q;
}
const yes = () => true;

describe("#1304 送っている最中の入力", () => {
  it("古い版として断られ、AI の版が届いても、打った文字が残り、続けて送られる", async () => {
    const q = typed();
    const sent: (string | undefined)[] = [];
    let shown = deck();
    const told = await q.send("D", async (_i, s) => {
      sent.push(deckTitle({ slides: [s] } as never));
      if (sent.length > 1) return { ok: true };
      shown = q.merge("D", deck("AI", "二")).deck;
      return { ok: false, stale: true };
    }, yes);
    expect(titles(shown)).toEqual(["人", "二"]);
    expect(sent).toEqual(["人", "人"]);
    expect(told).toEqual([]);
    expect(titles(q.merge("D", deck("次", "二")).deck)).toEqual(["次", "二"]); // 届いた後は、もう載せない
  });

  it("AI が前にスライドを足したら、新しい場所へ送る", async () => {
    const q = typed();
    const at: number[] = [];
    await q.send("D", async (i, _s, count) => {
      at.push(i);
      if (at.length > 1) { expect(count).toBe(3); return { ok: true }; }
      expect(titles(q.merge("D", deck("AI", "一", "二")).deck)).toEqual(["AI", "人", "二"]);
      return { ok: false, stale: true };
    }, yes);
    expect(at).toEqual([0, 1]);
  });

  it("AI がそのスライドを消したら、別のスライドには載せず、知らせる", async () => {
    const q = typed();
    let calls = 0;
    await q.send("D", async () => {
      calls++;
      expect(q.merge("D", deck("二"))).toMatchObject({ lost: 1, deck: { slides: [{}] } });
      return { ok: false, stale: true };
    }, yes);
    expect(calls).toBe(1);
  });

  it("送っている間に打ち足した分は、送り終えても残る", async () => {
    const q = typed();
    const d = deck("一", "二");
    await q.send("D", async () => { q.put("D", 0, slide("人々"), d.slides[0], 2); return { ok: true }; }, yes);
    expect(q.waits("D")).toBe(true);
    expect(titles(q.merge("D", deck("人", "二", "三")).deck)).toEqual(["人々", "二", "三"]); // 元は送った版
  });

  it("断られ続けたら止めて知らせる。文字は残り、次の変更を待つ", async () => {
    const q = typed();
    let calls = 0;
    const stale: Sent = { ok: false, stale: true };
    expect(await q.send("D", async () => { calls++; return stale; }, yes)).toEqual([stale]);
    expect(calls).toBe(MAX_TRIES);
    expect(q.waits("D")).toBe(true);
    expect(titles(q.merge("D", deck("AI", "二")).deck)[0]).toBe("人");
  });

  it("離れたタブの資料は 1 回だけ試し、戻ったときのために残す", async () => {
    const q = typed();
    let calls = 0;
    expect(await q.send("D", async () => { calls++; return { ok: false, stale: true }; }, () => false)).toEqual([]);
    expect([calls, q.waits("D"), q.waits("E")]).toEqual([1, true, false]);
  });

  it("中身が理由で断られたら、送り直さずに知らせる", async () => {
    const q = typed();
    const no: Sent = { ok: false, message: "図が読めません" };
    expect(await q.send("D", async () => no, yes)).toEqual([no]);
    expect(q.waits("D")).toBe(false);
  });
});
