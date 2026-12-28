/**
 * quadrant-bubbles.test.ts — the 2x2 figure with `size`, `sizeLabel`, `highlight` and `colors`: a wide figure with
 * circles whose area is the size, short names inside them, and nothing written over anything else.
 */
import { readFileSync, readdirSync } from "node:fs";
import JSZip from "jszip";
import { describe, it, expect } from "vitest";
import { midnightExecutive, type ThemeConfig } from "../src/engine/theme";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { canSerializeToMermaid, diagramSpecToYaml } from "../src/engine/diagram-serialize";
import { computeQuadrantBubbles } from "../src/engine/diagram-quadrant-bubbles";
import { quadrantPaint, quadrantProblems } from "../src/engine/quadrant-data";
import { paintDiagram } from "../src/engine/diagram-painter";
import { diagramExtent } from "../src/engine/figure-draw-region";
import { overlapArea, unclear } from "../src/engine/point-labels";
import { lostTexts } from "../src/engine/figure-lost-text";
import { diagramAlt } from "../src/engine/figure-alt";
import { contrastRatio } from "../src/engine/contrast";
import { figureColors } from "../src/engine/figure-colors";
import { createSession, exportPptxBytes, newProject } from "../src/mcp/session";
import { estTextWidth } from "../src/engine/draw-target";
import type { Box, DrawTarget, TextRun } from "../src/engine/draw-target";

const POINTS: [string, number, number, number][] = [
  ["1", 0.86, 0.84, 300], ["2", 0.74, 0.65, 200], ["3", 0.63, 0.8, 250], ["4", 0.9, 0.6, 150], ["5", 0.22, 0.8, 3200], ["6", 0.36, 0.66, 1800],
  ["7", 0.12, 0.62, 1200], ["8", 0.68, 0.34, 80], ["9", 0.84, 0.22, 70], ["10", 0.58, 0.18, 50], ["11", 0.2, 0.3, 900], ["12", 0.35, 0.16, 700],
];
const yaml = (set = "", points = POINTS) => `type: quadrant
nodes: []
quadrant:
  xLow: 始めにくい
  xHigh: 始めやすい
  yLow: 効果が小さい
  yHigh: 効果が大きい
  q1: すぐに始める
  q2: 計画する
  q3: 見送る
  q4: 空いた時間で
${set}  points:
${points.map(([l, x, y, s]) => `    - {label: "${l}", x: ${x}, y: ${y}, size: ${s}}`).join("\n")}
`;
const FULL = "  sizeLabel: 費用（万円）\n  highlight: [すぐに始める]\n  colors: [{name: すぐに始める, color: accent2}, {name: 計画する, color: accent1}]\n";
const spec = (set?: string, points?: typeof POINTS) => parseDiagramYaml(yaml(set, points))!;
const NAMED = POINTS.map(([, ...p], i) => [["注文の一本化", "番号の統一", "検品", "送り状の先刷り", "倉庫の自動化", "需要の予測", "工場の建て増し", "棚の表示", "帳票の見直し", "朝会の短縮", "自社の便を持つ", "海外への販売"][i], ...p] as [string, number, number, number]);

interface Drawn { texts: { runs: TextRun[]; box: Box }[]; shapes: { kind: string; box: Box; fill: string | null }[] }
function draw(s = spec(FULL), theme: ThemeConfig = midnightExecutive(), region?: Box): Drawn {
  const out: Drawn = { texts: [], shapes: [] };
  const dt = { background() {}, line() {}, beginGroup() {}, endGroup() {}, wedge() {}, shape: (kind: string, box: Box, o: { fill: string | null }) => out.shapes.push({ kind, box, fill: o.fill }), text: (runs: TextRun[], box: Box) => out.texts.push({ runs, box }) } as unknown as DrawTarget;
  paintDiagram(dt, s, theme, { omitTitle: true, useHeaderBar: false, ...(region && { region }) });
  return out;
}

/** The quadrant of a point, as a box. */
const cellOf = (lay: ReturnType<typeof computeQuadrantBubbles>, x: number, y: number) => lay.areas[(y >= 0.5 ? 0 : 2) + (x >= 0.5 ? 1 : 0)].cell;
const LONG = NAMED.map(([n, ...p], i) => [i % 2 ? `${n}と取引先への説明` : `全国の拠点で進める${n}`, ...p] as [string, number, number, number]);
const PLACES = [["全面", undefined], ["文の横", { w: 7, h: 4.6 }], ["せまい列", { w: 5, h: 4 }], ["低い枠", { w: 8, h: 3 }]] as const;
describe.each(PLACES)("円の大きさを書いた 2×2 の図: %s", (_n, region) => {
  it.each([["番号", POINTS], ["名前", NAMED]] as const)("%s: 字と円、字と字が重ならず、枠の中に収まる", (_l, points) => {
    const lay = computeQuadrantBubbles(spec(FULL, points as typeof POINTS), 1, region);
    const circles = lay.points.map((p) => ({ x: p.x - p.r, y: p.y - p.r, w: 2 * p.r, h: 2 * p.r }));
    const names = lay.areas.map((a) => a.text);
    lay.points.forEach((p, i) => {
      const own = p.inside ? [] : [circles[i]];
      if (!p.inside) for (const c of [...own, ...circles.filter((_, j) => j !== i)]) expect(overlapArea(p.box, c), p.label).toBeLessThan(1e-6);
      for (const n of names) expect(overlapArea(p.box, n), p.label).toBeLessThan(1e-6);
      lay.points.forEach((o, j) => { if (j !== i) expect(overlapArea(p.box, o.box), `${p.label} / ${o.label}`).toBeLessThan(1e-6); });
      expect(p.box.x).toBeGreaterThanOrEqual(lay.plot.x - 1e-6);
      expect(p.box.x + p.box.w).toBeLessThanOrEqual(lay.plot.x + lay.plot.w + 1e-6);
      const [, x, y] = points[i]; // over the line, the name would say another quadrant
      if (!p.inside) expect(overlapArea(p.box, cellOf(lay, x, y)), p.label).toBeCloseTo(p.box.w * p.box.h, 6);
    });
    for (const n of names) for (const [i, c] of circles.entries()) expect(overlapArea(n, c), points[i][0]).toBeLessThan(1e-6);
  });
  it("枠の形いっぱいに広がる", () => {
    const { bbox } = computeQuadrantBubbles(spec(FULL), 1, region);
    if (region) expect((bbox.maxX - bbox.minX) / (bbox.maxY - bbox.minY)).toBeCloseTo((region.w - 0.24) / (region.h - 0.24), 0);
    else expect(bbox.maxX - bbox.minX).toBeGreaterThan(11);
  });
});

describe("枠の大きさを変えても", () => {
  const sizes = [3.6, 4.2, 5, 6.5, 8, 11].flatMap((w) => [3, 3.8, 5].map((h) => ({ w, h })));
  it.each([["番号", POINTS], ["名前", NAMED], ["長い名前", LONG]] as const)("%s は自分の領域から出ない", (_l, points) => {
    const out = sizes.flatMap((region) => {
      const lay = computeQuadrantBubbles(spec(FULL, points as typeof POINTS), 1, region);
      return lay.points.flatMap((p, i) => (p.inside || overlapArea(p.box, cellOf(lay, points[i][1], points[i][2])) > p.box.w * p.box.h - 1e-6 ? [] : [`${region.w}x${region.h} ${p.label}`]));
    });
    expect(out).toEqual([]);
  });
  it("離れた点の円は、重ならない", () => {
    for (const region of sizes) {
      const { points } = computeQuadrantBubbles(spec(FULL), 1, region);
      points.forEach((a, i) => points.slice(0, i).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y), `${region.w}x${region.h} ${a.label} ${b.label}`).toBeGreaterThan(a.r + b.r)));
    }
  });
});

describe("小さい円を大きめに描いたときの断り", () => {
  const said = (points: typeof POINTS, region?: { w: number; h: number }) => computeQuadrantBubbles(spec(FULL, points), 1, region).words.filter((w) => w.lines.join("").includes("実際より大きく"));
  it("底上げした円があるときだけ、図の中に 1 回出る", () => {
    const even: typeof POINTS = [["a", 0.2, 0.8, 100], ["b", 0.8, 0.8, 60], ["c", 0.8, 0.2, 80]];
    expect(said(even)).toEqual([]);
    for (const region of [undefined, { w: 3.6, h: 4 }, { w: 8, h: 4 }]) expect(said([...even, ["d", 0.2, 0.2, 0.1]], region)).toHaveLength(1);
  });
  it("ほかの字とも図とも重ならず、図の幅に収まる", () => {
    for (const w of [3.6, 4.2, 6.5, 11]) {
      const lay = computeQuadrantBubbles(spec(FULL), 1, { w, h: 4 });
      const note = said(POINTS, { w, h: 4 })[0];
      expect(note, `${w}`).toBeDefined();
      for (const o of [lay.plot, ...lay.words.filter((x) => x.lines.join() !== note.lines.join()).map((x) => x.box)]) expect(overlapArea(note.box, o), `${w}`).toBeLessThan(1e-6);
      expect(estTextWidth(note.lines[0], 9) / 72, `${w}`).toBeLessThanOrEqual(note.box.w);
      expect(note.box.y + note.box.h).toBeLessThanOrEqual(lay.bbox.maxY + 1e-6);
    }
  });
});

describe("名前は、自分の円にはっきり近い", () => {
  it.each([[8, 4.4], [9, 4], [11, 5], [6.5, 4.5]])("%d x %d", (w, h) => {
    const { points } = computeQuadrantBubbles(spec(FULL, NAMED), 1, { w, h });
    const out = points.filter((p) => !p.inside && unclear(p.box, p, points.filter((o) => o !== p)) > 1e-6).map((p) => p.label);
    expect(out).toEqual([]);
  });
});

describe("内蔵テンプレートの PPTX で", () => {
  const DIR = "public/templates/slide/";
  const files = readdirSync(DIR).filter((f) => f.endsWith(".pptx"));
  const fence = (points: typeof POINTS) => `\`\`\`diagram\n${yaml(FULL, points)}\n\`\`\``;
  const md = `# 1 枚に\n\n${fence(NAMED)}\n\n---\n\n# 文の横に\n\n- 最初の半年は 4 件に絞る\n- 残りは結果を見て決める\n\n${fence(NAMED)}\n\n---\n\n# 長い名前\n\n${fence(LONG)}\n`;
  it.each(files)("%s: 名前が中央の線をまたがず、点と同じ側にある", async (file) => {
    const s = createSession(null);
    await newProject(s, readFileSync(DIR + file), md);
    const zip = await JSZip.loadAsync((await exportPptxBytes(s, "skip")).bytes);
    for (const [n, points] of [[1, NAMED], [2, NAMED], [3, LONG]] as const) {
      const xml = await zip.file(`ppt/slides/slide${n}.xml`)!.async("string");
      const shapes = [...xml.matchAll(/<p:(sp|cxnSp)>[\s\S]*?<\/p:\1>/g)].map(([x]) => {
        const [, a, b] = /<a:off x="(-?\d+)" y="(-?\d+)"/.exec(x)?.map(Number) ?? [0, 0, 0];
        const [, w, h] = /<a:ext cx="(\d+)" cy="(\d+)"/.exec(x)?.map(Number) ?? [0, 0, 0];
        return { x: a, y: b, w, h, dash: x.includes("<a:prstDash val=\"dash") || x.includes("sysDash"), text: [...x.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((t) => t[1]).join("") };
      });
      const [across, down] = [shapes.find((o) => o.dash && o.w === 0)!.x, shapes.find((o) => o.dash && o.h === 0)!.y];
      for (const [name, x, y] of points) {
        const t = shapes.find((o) => o.text === name)!;
        expect(t, `${n} 枚目 ${name}`).toBeDefined();
        expect(x >= 0.5 ? t.x >= across : t.x + t.w <= across, `${n} 枚目 ${name} の左右`).toBe(true);
        expect(y >= 0.5 ? t.y + t.h <= down : t.y >= down, `${n} 枚目 ${name} の上下`).toBe(true);
      }
    }
  });
});

describe("円", () => {
  it("小さい円も見落とさない大きさで、薄くした円も背景との比が 3 以上", () => {
    const { points } = computeQuadrantBubbles(spec(FULL, [["大", 0.2, 0.2, 100000], ["小", 0.8, 0.2, 1]]), 1);
    expect(points[1].r * 72).toBeGreaterThan(4);
    for (const bg of ["#FFFFFF", "#1C1D22", "#F5F0E8"]) for (const accent1 of ["E3A63A", "0B6FB8", "C94A1C", "F7D154"]) {
      const theme: ThemeConfig = { ...midnightExecutive(), diagram_style: { ...midnightExecutive().diagram_style, slide_bg: bg }, figure: figureColors({ accent1, accent2: "888888", lt1: "FFFFFF", dk1: "1E293B" }, bg.slice(1))! };
      const p = quadrantPaint(spec("  highlight: [すぐに始める]\n").quadrant!, theme);
      expect(contrastRatio(p.points[7].fill, bg), `${accent1} / ${bg}`).toBeGreaterThanOrEqual(3);
      expect(contrastRatio(p.points[4].ink, p.points[4].fill)).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("面積が size に比例する", () => {
    const { points } = computeQuadrantBubbles(spec(FULL), 1);
    const r = (l: string) => points.find((p) => p.label === l)!.r;
    expect((r("5") / r("11")) ** 2).toBeCloseTo(3200 / 900, 3);
    expect((r("5") / r("1")) ** 2).toBeCloseTo(3200 / 300, 3);
  });
  it("短い番号は円の中、入らないものは横に書く", () => {
    const { points } = computeQuadrantBubbles(spec(FULL), 1);
    expect(points.find((p) => p.label === "5")!.inside).toBe(true);
    expect(points.find((p) => p.label === "11")!.inside).toBe(true);
    expect(computeQuadrantBubbles(spec(FULL, NAMED), 1).points.filter((p) => p.inside && p.label.length > 6)).toEqual([]);
  });
  it("端の円も枠からはみ出さない", () => {
    const { points, plot } = computeQuadrantBubbles(spec("", [["a", 1, 1, 9], ["b", 0, 0, 9]]), 1);
    for (const p of points) {
      expect(p.x - p.r).toBeGreaterThanOrEqual(plot.x - 1e-6);
      expect(p.x + p.r).toBeLessThanOrEqual(plot.x + plot.w + 1e-6);
      expect(p.y - p.r).toBeGreaterThanOrEqual(plot.y - 1e-6);
    }
  });
});

describe("色", () => {
  const accents = { accent1: "#0B6FB8", accent2: "#D9531E" };
  const colors = figureColors({ accent1: "0B6FB8", accent2: "D9531E", lt1: "FFFFFF", dk1: "1E293B" }, "FFFFFF")!;
  const theme: ThemeConfig = { ...midnightExecutive(), figure: { ...colors, accents } };
  const q = (set: string) => spec(set).quadrant!;
  it("領域の名前で書いた色が、その領域の円に付く。点の名前の色が先", () => {
    const p = quadrantPaint(q("  colors: [{name: すぐに始める, color: accent2}, {name: \"1\", color: \"#0B6FB8\"}]\n"), theme);
    expect(p.points[2].fill).toBe(p.points[1].fill);
    expect(p.points[1].fill).not.toBe(p.points[4].fill);
    expect(p.points[0].fill).toBe("#0B6FB8");
  });
  it("highlight の領域だけに薄い塗りが付き、ほかの円は薄くなる。色を書いた円はそのまま", () => {
    const p = quadrantPaint(q(FULL), theme);
    expect(p.areas.q1.lit).toBe(true);
    expect([p.areas.q2, p.areas.q3, p.areas.q4].some((a) => a.lit)).toBe(false);
    expect(p.areas.q1.fill).not.toBe(p.areas.q3.fill);
    const plain = quadrantPaint(q(""), theme);
    expect(p.points[4].fill).toBe(plain.points[4].fill); // 計画する: accent1 と書いた
    expect(p.points[10].fill).not.toBe(plain.points[10].fill);
  });
  it("円の中の字と領域の名前は、どの色の上でも読める", () => {
    for (const c of ["accent1", "accent2", "#F7D154", "#94A3B8", "#101010"]) {
      const p = quadrantPaint(q(`  highlight: [すぐに始める]\n  colors: [{name: すぐに始める, color: "${c}"}]\n`), theme);
      for (const o of p.points) expect(contrastRatio(o.ink, o.fill), `${c} ${o.fill}`).toBeGreaterThanOrEqual(4.5);
      for (const a of Object.values(p.areas)) expect(contrastRatio(a.ink, a.fill ?? theme.diagram_style.slide_bg ?? "#FFFFFF"), c).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("size が無い図で、目立たせない領域の名前は、目立たせる領域の色にならない", () => {
    const p = quadrantPaint(parseDiagramYaml(yaml("  highlight: [すぐに始める]\n").replace(/, size: \d+/g, ""))!.quadrant!, theme);
    expect(p.areas.q4.ink).not.toBe(p.areas.q1.ink);
  });
  it("size が無い図でも色と塗りが効き、書かない図は今のまま", () => {
    const bare = (set: string) => parseDiagramYaml(yaml(set).replace(/, size: \d+/g, ""))!;
    const fills = (s: ReturnType<typeof bare>) => draw(s, theme).shapes.map((o) => o.fill);
    expect(new Set(fills(bare("")).slice(4)).size).toBe(1);
    expect(new Set(fills(bare(FULL.replace(/ {2}sizeLabel.*\n/, ""))).slice(4)).size).toBeGreaterThan(2);
    expect(new Set(fills(bare(FULL.replace(/ {2}sizeLabel.*\n/, ""))).slice(0, 4)).size).toBe(2);
  });
});

describe("書いたものが失われない", () => {
  it("YAML にして戻しても同じ。Mermaid には書けない", () => {
    const s = spec(FULL);
    expect(parseDiagramYaml(diagramSpecToYaml(s))!.quadrant).toEqual(s.quadrant);
    expect(canSerializeToMermaid(s)).toBe(false);
    expect(canSerializeToMermaid(parseDiagramYaml(yaml("").replace(/, size: \d+/g, ""))!)).toBe(true);
  });
  it("円の大きさの意味を図の中に書く。代替テキストにも大きさが入る", () => {
    expect(draw().texts.some((t) => t.runs.some((r) => r.text.includes("費用（万円）")))).toBe(true);
    expect(lostTexts(spec(FULL))).toEqual([]);
    expect(JSON.stringify(diagramAlt(spec(FULL)))).toContain("費用（万円） 3200");
  });
  it("効かない設定を伝える", () => {
    expect(quadrantProblems(spec(FULL).quadrant!)).toEqual([]);
    const s = spec("  highlight: [無い名前]\n  colors: [{name: これも無い, color: 赤}]\n").quadrant!;
    expect(quadrantProblems(s).join("\n")).toMatch(/無い名前[\s\S]*これも無い[\s\S]*赤/);
    const none = parseDiagramYaml(yaml("  sizeLabel: 費用\n").replace(/, size: \d+/g, ""))!.quadrant!;
    expect(quadrantProblems(none).join()).toContain("sizeLabel");
    const one = parseDiagramYaml(yaml("").replace(", size: 300", ""))!.quadrant!;
    expect(quadrantProblems(one).join()).toContain("1");
  });
  it("枠の大きさを測る所も同じ形で測る", () => {
    const b = diagramExtent(spec(FULL))!;
    expect(b.maxX - b.minX).toBeGreaterThan(11);
  });
});
