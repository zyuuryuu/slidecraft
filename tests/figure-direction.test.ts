/** The direction a figure is written in is kept in a narrow place too (owner 2027-01-02); when it can't be read there, the turn is told. */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { mermaidToDiagramSpec } from "../src/engine/mermaid-to-diagram";
import { arrangedSpec, type Box, type FigureBox } from "../src/engine/draw-target";
import { arrangedIn } from "../src/engine/figure-draw-region";
import { diagramNodeBoxes } from "../src/engine/diagram-painter";
import { paintedExtent } from "../src/engine/figure-painted-extent";
import { turnedMessage } from "../src/engine/figure-arrange";
import { parseMd } from "../src/engine/md-parser";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { buildCatalog } from "../src/engine/template-catalog";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";

const COLUMN: FigureBox = { x: 6.9, y: 1.6, w: 5.5, h: 4.7, textPt: 18 };
const steps = (n: number, d: string, label = "") => `flowchart ${d}\n` + Array.from({ length: n - 1 }, (_, i) => ` N${i}[工程${i + 1}の作業] -->${label} N${i + 1}[工程${i + 2}の作業]`).join("\n");
const REVIEW = (d: string) => `flowchart ${d}\n subgraph core[コア]\n A[受付] --> B[審査]\n end\n subgraph data[データ]\n C[(台帳)]\n end\n B -->|登録| C\n B --> D{承認?}\n D -->|はい| E[完了]\n D -->|いいえ| A`;

describe("the written direction", () => {
  it.each([
    ["4 steps with labels", steps(4, "LR", "|受け渡し|"), "LR"], ["5 steps", steps(5, "LR"), "LR"], ["7 steps", steps(7, "LR"), "LR"], ["6 steps RL", steps(6, "RL"), "RL"],
    ["a branching flow with groups", REVIEW("LR"), "LR"], ["5 steps TB", steps(5, "TB"), "TB"], ["groups TB", REVIEW("TB"), "TB"],
  ])("%s is kept in half a slide, readable, boxes apart", (_n, mermaid, direction) => {
    const s = mermaidToDiagramSpec(mermaid)!;
    const at = arrangedIn(s, COLUMN);
    expect(arrangedSpec(s, at).direction).toBe(direction);
    expect(turnedMessage(s, at)).toBeUndefined();
    const e = paintedExtent(s, { omitTitle: true, useHeaderBar: false, region: at })!;
    expect(e.minFontPt).toBeGreaterThanOrEqual(10);
    expect(e.minX).toBeGreaterThanOrEqual(COLUMN.x - 0.05);
    expect(e.maxX).toBeLessThanOrEqual(COLUMN.x + COLUMN.w + 0.05);
    const boxes = [...diagramNodeBoxes(s, { omitTitle: true, region: at })!].filter(([id]) => !s.groups.some((g) => g.id === id)).map(([, b]) => b);
    const apart = (a: Box, b: Box) => Math.max(a.x - b.x - b.w, b.x - a.x - a.w, a.y - b.y - b.h, b.y - a.y - a.h);
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) expect(apart(a, b)).toBeGreaterThan(0.17);
  });

  it("is given up when the labels have no room, and the reason is told", () => {
    const s = mermaidToDiagramSpec(steps(7, "LR", "|受け渡し|"))!;
    const at = arrangedIn(s, COLUMN);
    expect(at.arranged?.direction).toBe("TB");
    expect(turnedMessage(s, at)).toMatch(/横（LR）の指定.*縦（TB）で描いています/);
  });

  let tpl: TemplateData;
  beforeAll(async () => { tpl = await loadTemplate(readFileSync(resolve(__dirname, "../public/templates/slide/エグゼクティブ_Executive_TemplateOnly.pptx"))); });
  it("the review list says so once, as information", () => {
    const issues = (m: string) => diagnoseDeck(parseMd(`# 表紙\n\n---\n\n# 図\n\n- 売上は前年を上回った\n- 新規の顧客が増えた\n- 解約は減っている\n\n\`\`\`mermaid\n${m}\n\`\`\`\n\n---\n\n# 終わり`), buildCatalog(tpl), tpl.layouts).filter((i) => i.id === "diagram-turned");
    expect(issues(steps(7, "LR", "|受け渡し|")).map((i) => i.level)).toEqual(["info"]);
    expect(issues(steps(3, "LR"))).toEqual([]);
  });
});
