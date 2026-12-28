/**
 * roadmap-phases.test.ts — a plan (`style: roadmap`) with `phases`, a band under the years on the same time axis, and
 * `colors` for its bars by task, section or phase name.
 */
import { describe, it, expect } from "vitest";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { diagramSpecToYaml, canSerializeToMermaid } from "../src/engine/diagram-serialize";
import { computeRoadmapLayout } from "../src/engine/diagram-roadmap";
import { BUILTIN_GANTT, inkOn, tellApart } from "../src/engine/series-colors";
import { roadmapProblems } from "../src/engine/roadmap-phases";
import { contrastRatio } from "../src/engine/contrast";
import { estTextWidth } from "../src/engine/draw-target";
import { overlapArea } from "../src/engine/point-labels";
import { lostTexts } from "../src/engine/figure-lost-text";
import { diagramAlt } from "../src/engine/figure-alt";

const PHASES = `  phases:
    - {name: 土台を整える, note: 1つの画面で注文, start: 0, end: 366}
    - {name: つなぐ, note: 在庫が毎日合う, start: 366, end: 731}
    - {name: 広げる, note: 全拠点が同じやり方, start: 731, end: 1096}
`;
const COLORS = `  colors:
    - {name: 番号を統一, color: accent2}
    - {name: 人と体制, color: "#64748B"}
    - {name: 節目, color: accent2}
`;
const yaml = (set = "", style = "  style: roadmap\n  yearStart: 4\n") => `type: gantt
nodes: []
gantt:
  startDate: "2027-04-01"
${style}${set}  tasks:
    - {name: Webに一本化, section: 受注, start: 0, end: 255}
    - {name: 番号を統一, section: 受注, start: 273, end: 547}
    - {name: 返品を当日登録, section: 在庫, start: 91, end: 365}
    - {name: 推進チーム, section: 人と体制, start: 0, end: 182}
    - {name: 各拠点に担当を置く, section: 人と体制, start: 200, end: 1095}
    - {name: 投資の判断1, section: 節目, start: 366, end: 366, status: milestone}
`;
const spec = (set?: string, style?: string) => parseDiagramYaml(yaml(set, style))!;
const ACCENTS = { accent1: "#0B6FB8", accent2: "#D9531E" };
const lay = (set?: string, region?: { w: number; h: number }, planned = BUILTIN_GANTT.planned) => computeRoadmapLayout(spec(set), 1, { ...BUILTIN_GANTT, planned }, region, { accents: ACCENTS, page: "#FFFFFF" });
const PLACES = [["全面", undefined], ["文の横", { w: 6.5, h: 4 }], ["低い枠", { w: 11, h: 2.6 }]] as const;

describe.each(PLACES)("段階の帯: %s", (_n, region) => {
  it("年度の見出しと左右がそろい、見出しと棒の間に立つ", () => {
    const l = lay(PHASES, region);
    expect(l.phases).toHaveLength(3);
    l.phases.forEach((p, i) => {
      const year = l.heads[0].cells[i];
      expect(p.box.x).toBeCloseTo(year.x, 1);
      expect(p.box.x + p.box.w).toBeCloseTo(year.x + year.w, 1);
      const heads = l.heads.flatMap((h) => h.cells);
      expect(p.box.y).toBeGreaterThanOrEqual(Math.max(...heads.map((c) => c.y + c.h)) - 1e-6);
      expect(p.box.y + p.box.h).toBeLessThanOrEqual(l.axis.y0 + 1e-6);
      for (const r of l.rules) expect(Math.min(r.y0, r.y1)).toBeGreaterThanOrEqual(p.box.y + p.box.h - 1e-6);
    });
  });
  it("名前と説明が帯の中に収まる", () => {
    const l = lay(PHASES, region);
    for (const p of l.phases) {
      expect((p.name.length * l.pt + p.note.length * l.smallPt) * 1.4 / 72).toBeLessThanOrEqual(p.box.h);
      for (const t of p.name) expect(estTextWidth(t, l.pt) / 72).toBeLessThanOrEqual(p.box.w);
      for (const t of p.note) expect(estTextWidth(t, l.smallPt) / 72).toBeLessThanOrEqual(p.box.w);
    }
  });
});

describe("段階の帯の色と行", () => {
  it("後の段階ほど色が濃く、字はどれも読める", () => {
    const fills = lay(PHASES).phases.map((p) => p.color);
    const depth = fills.map((c) => contrastRatio(c, "#FFFFFF"));
    expect(depth[0]).toBeLessThan(depth[1]);
    expect(depth[1]).toBeLessThan(depth[2]);
    for (const c of fills) expect(contrastRatio(c, inkOn(c))).toBeGreaterThanOrEqual(4.5);
  });
  it("重なる段階は 2 行に分かれる", () => {
    const [a, b] = lay("  phases: [{name: 前半, start: 0, end: 500}, {name: 後半, start: 300, end: 900}]\n").phases;
    expect(overlapArea(a.box, b.box)).toBe(0);
    expect(b.box.y).toBeGreaterThan(a.box.y);
  });
  it("作業より後の段階も、時間の軸に入る", () => {
    const l = lay("  phases: [{name: その後, start: 1096, end: 1461}]\n");
    expect(l.phases[0].box.x + l.phases[0].box.w).toBeLessThanOrEqual(l.axis.x1 + 1e-6);
    expect(l.phases[0].box.w).toBeGreaterThan(1);
  });
});

describe("棒の色", () => {
  const color = (l: ReturnType<typeof lay>, name: string) => [...l.bars, ...l.milestones].find((b) => b.name.lines.join("") === name)?.color;
  it("作業の名前の色が先、次にまとまりの名前の色、書かなければ今のまま", () => {
    const [l, plain] = [lay(COLORS), lay()];
    expect(color(l, "番号を統一")).not.toBe(color(plain, "番号を統一"));
    expect(color(l, "番号を統一")).toBe(color(l, "投資の判断1"));
    expect(color(l, "推進チーム")).toBe("#64748B");
    expect(color(l, "Webに一本化")).toBe(color(plain, "Webに一本化"));
    expect(color(plain, "投資の判断1")).toBeUndefined();
  });
  it("書いた色が、色を書かない棒の色と同じになるときは、書かない棒が別の色になる", () => {
    const l = lay(COLORS, undefined, ACCENTS.accent2);
    expect(tellApart(color(l, "Webに一本化")!, color(l, "番号を統一")!)).toBe(true);
  });
});

describe("書いたものが失われない", () => {
  it("YAML にして戻しても同じ。Mermaid には書けない", () => {
    const s = spec(PHASES + COLORS);
    expect(parseDiagramYaml(diagramSpecToYaml(s))!.gantt).toEqual(s.gantt);
    expect(canSerializeToMermaid(s)).toBe(false);
    expect(lostTexts(s)).toEqual([]);
    expect(JSON.stringify(diagramAlt(s))).toContain("土台を整える 1つの画面で注文");
  });
  it("効かない設定を伝える", () => {
    expect(roadmapProblems(spec(PHASES + COLORS).gantt!)).toEqual([]);
    expect(roadmapProblems(spec(PHASES + COLORS, "").gantt!).join()).toContain("style: roadmap");
    expect(roadmapProblems(spec("  colors: [{name: 無い作業, color: 赤}]\n  phases: [{name: 逆, start: 9, end: 3}]\n").gantt!).join("\n")).toMatch(/無い作業[\s\S]*赤[\s\S]*逆/);
  });
  it("設定を書かない計画は、位置も色も今のまま", () => {
    const { phases, ...rest } = lay();
    expect(phases).toEqual([]);
    const plain = computeRoadmapLayout(spec(), 1, BUILTIN_GANTT);
    expect({ ...rest, phases }).toEqual(plain);
  });
});
