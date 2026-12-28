/**
 * layout-block-tighten-1217.test.ts — 要素の多い ```layout ブロック：番号の丸が縦に伸びない（#1217）、入らないときは
 * 文字と余白を同じ割合で詰めてから知らせる、グラフの高さを先に取る、px と fr を混ぜた列。
 */
import { describe, expect, it } from "vitest";
import { planLayoutBlock } from "../src/engine/layout-block-paint";
import type { Laid } from "../src/engine/layout-block-flex";

const BOX = { x: 0.8, y: 1.8, w: 11.7, h: 4.4 };
const plan = (src: string, box = BOX) => planLayoutBlock(src, box, { basePt: 16 });
const all = (l: Laid): Laid[] => [l, ...l.kids.flatMap(all)];
const bottom = (l: Laid) => Math.max(...all(l).map((k) => k.y + k.h));
const PX = 1 / 96;

describe("#1217 高さを決めた箱は、横並びで伸びない", () => {
  const circle = `<div style="width:30px; height:30px; background:var(--accent1); border-radius:15px"><p>1</p></div>`;
  const text = `<div style="flex:1; background:var(--bg2)"><h3>見出し</h3><p>説明の文</p><p>説明の文</p></div>`;
  it.each(["display:flex; gap:10px", "display:grid; grid-template-columns:1fr 4fr"])("%s", (style) => {
    const row = plan(`<div style="${style}">${circle}${text}</div>`).laid.kids[0];
    expect(row.kids[0].h).toBeCloseTo(30 * PX, 6);
    expect(row.kids[0].y).toBeCloseTo(row.y, 6);
    expect(row.h).toBeGreaterThan(30 * PX * 1.5);
  });
  it("高さを書かない子は、今までどおり行の高さまで伸びる", () => {
    const row = plan(`<div style="display:flex; gap:10px"><div style="background:var(--bg2)"><p>1</p></div>${text}</div>`).laid.kids[0];
    expect(row.kids[0].h).toBeCloseTo(row.kids[1].h, 6);
  });
});

describe("入らないときは、文字と余白を一緒に詰める", () => {
  const rows = (n: number) => `<div style="display:flex; flex-direction:column; gap:12px">${`<div style="background:var(--bg2); padding:8px"><p>行の文</p></div>`.repeat(n)}</div>`;
  it("入る量なら、大きさも余白も変えない", () => {
    const { laid } = plan(rows(4));
    expect(laid.kids[0].kids[0].kids[0].pt).toBe(16);
    expect(laid.kids[0].kids[1].y - laid.kids[0].kids[0].y - laid.kids[0].kids[0].h).toBeCloseTo(12 * PX, 6);
  });
  it("あふれる量は、枠に収まるまで同じ割合で詰める", () => {
    const { laid, issues } = plan(rows(8));
    expect(issues).toEqual([]);
    expect(bottom(laid)).toBeLessThanOrEqual(BOX.y + BOX.h + 1e-6);
    const [a, b] = laid.kids[0].kids;
    const k = a.kids[0].pt! / 16;
    expect(k).toBeLessThan(1);
    expect(b.y - a.y - a.h).toBeCloseTo(12 * PX * k, 6);
  });
  it("下限まで詰めても入らない量は知らせる。文字は 11pt より小さくしない", () => {
    const { laid, issues } = plan(rows(20));
    expect(issues.map((i) => i.code)).toContain("overflow");
    expect(laid.kids[0].kids[0].kids[0].pt!).toBeGreaterThanOrEqual(11);
  });
  it("詰めた文字の大きさは、描いた図の中の文字にも効く", () => {
    const svg = `<svg viewBox="0 0 100 20" style="height:40px"><text x="0" y="10">字</text></svg>`;
    const { laid } = plan(rows(8).replace(/<\/div>$/, `${svg}</div>`));
    const pt = laid.kids[0].kids[0].kids[0].pt!;
    expect(pt).toBeLessThan(16);
    expect(JSON.stringify(all(laid).find((l) => l.drawing)!.drawing)).toContain(String(pt));
  });
});

describe("グラフの高さを先に取る", () => {
  const chart = `<diagram>\ntype: xychart\nnodes: []\nxychart:\n  categories: [a, b]\n  series:\n    - {kind: bar, name: n, values: [1, 2]}\n</diagram>`;
  const page = (n: number) => `<div style="display:flex; flex-direction:column; gap:14px">${chart}${`<div style="background:var(--bg2); padding:8px"><p>帯の文</p></div>`.repeat(n)}</div>`;
  const chartOf = (l: Laid) => all(l).find((k) => k.node.t === "diagram")!;
  it("文を少し詰めれば足りるときは、読める高さを残す", () => {
    const { laid, issues } = plan(page(4));
    expect(issues).toEqual([]);
    expect(chartOf(laid).h).toBeGreaterThanOrEqual(2.2);
  });
  it("帯が増えても、帯は枠の下へ出ない", () => {
    const { laid, issues } = plan(page(6));
    expect(issues).toEqual([]);
    expect(bottom(laid)).toBeLessThanOrEqual(BOX.y + BOX.h + 1e-6);
  });
});

describe("px と fr を混ぜた列", () => {
  const cells = "<p>a</p><p>b</p><p>c</p><p>d</p>";
  it("px はそのまま、fr は残りを分ける", () => {
    const { laid, issues } = plan(`<div style="display:grid; grid-template-columns:170px 1fr 2fr 90px; gap:10px">${cells}</div>`);
    expect(issues).toEqual([]);
    const w = laid.kids[0].kids.map((k) => k.w);
    expect(w[0]).toBeCloseTo(170 * PX, 6);
    expect(w[3]).toBeCloseTo(90 * PX, 6);
    expect(w[2]).toBeCloseTo(w[1] * 2, 6);
    expect(w.reduce((a, b) => a + b, 0) + 30 * PX).toBeCloseTo(BOX.w, 6);
  });
  it("px の合計が枠より広いと知らせ、読めない書き方は css として知らせる", () => {
    expect(plan(`<div style="display:grid; grid-template-columns:900px 900px">${cells}</div>`).issues.map((i) => i.code)).toEqual(["overflow"]);
    for (const v of ["auto 1fr", "0px 1fr"]) expect(plan(`<div style="display:grid; grid-template-columns:${v}">${cells}</div>`).issues.map((i) => i.code)).toEqual(["css"]);
  });
});
