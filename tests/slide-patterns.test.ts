/**
 * slide-patterns.test.ts — the page patterns the AI picks for management reports: every one must work as it is on
 * every bundled template (no diagnostic, one slide, every figure drawn), and the sample deck is the same text.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import * as S from "../src/mcp/session";
import * as G from "../src/mcp/guides";
import { getBootstrap } from "../src/mcp/bootstrap";
import { SLIDE_PATTERNS, slidePatternMenu } from "../src/engine/slide-patterns";
import JSZip from "jszip";
import { tellApart } from "../src/engine/series-colors";
import { slideFigures } from "../src/engine/slide-figures";

const TEMPLATES = resolve(__dirname, "../public/templates/slide");
const bundled = readdirSync(TEMPLATES).filter((f) => f.endsWith(".pptx")).sort();
const DECK = SLIDE_PATTERNS.map((p) => p.markdown).join("\n\n---\n\n");

describe("page patterns", () => {
  it("ids are unique, and each says when to use it and how to fill it", () => {
    expect(new Set(SLIDE_PATTERNS.map((p) => p.id)).size).toBe(SLIDE_PATTERNS.length);
    for (const p of SLIDE_PATTERNS) expect([p.id, !!p.when && !!p.tips && !!p.label]).toEqual([p.id, true]);
  });

  it("no pattern pins a layout or writes a colour of its own (it has to follow any template)", () => {
    for (const p of SLIDE_PATTERNS) expect([p.id, p.markdown.match(/<!-- slide:|#[0-9a-f]{6}\b|rgb\(/i)]).toEqual([p.id, null]);
  });

  it("samples/deck-06-report-patterns.md is the same slides", () => {
    expect(readFileSync(resolve(__dirname, "../samples/deck-06-report-patterns.md"), "utf8").trimEnd()).toBe(DECK);
  });

  it.each(bundled)("%s: one slide per pattern, no diagnostic, all exported as editable charts", async (file) => {
    const s = S.createSession(null);
    await S.newProject(s, readFileSync(resolve(TEMPLATES, file)), DECK);
    expect(S.getDeck(s).slides).toHaveLength(SLIDE_PATTERNS.length);
    expect(S.getDiagnostics(s).issues.map((i) => `${SLIDE_PATTERNS[i.slideIndex].id}: ${i.message}`)).toEqual([]);
    const { bytes, skipped, charts } = await S.exportPptxBytes(s, "reject", "native");
    expect(skipped).toEqual([]);
    expect(charts?.native).toBe(10); // bridge, two on the dashboard, trend, ranking, portfolio, analysis, process, two for whole and part
    // Text in the charts, and in what is drawn on them (table columns, brackets), stays readable: 10pt or more.
    for (const [name, data] of Object.entries((await JSZip.loadAsync(bytes)).files)) {
      if (!/^ppt\/(charts\/chart|drawings\/)[^/]*\.xml$/.test(name)) continue;
      const sizes = [...(await data.async("string")).matchAll(/\bsz="(\d+)"/g)].map((m) => Number(m[1]) / 100);
      expect([name, Math.min(...sizes, 99)]).toSatisfy(([, pt]: [string, number]) => pt >= 10);
    }
    for (const [i, slide] of S.getDeck(s).slides.entries()) {
      expect([SLIDE_PATTERNS[i].id, slideFigures(slide).length]).toEqual([SLIDE_PATTERNS[i].id, 1]);
    }
  }, 30_000); // 16 pages drawn and exported: close to the default 5 s on a busy machine

  it.each(bundled)("%s: the two parts of a process bar never look alike, in the highlighted row or out of it", async (file) => {
    const s = S.createSession(null);
    await S.newProject(s, readFileSync(resolve(TEMPLATES, file)), SLIDE_PATTERNS.find((p) => p.id === "process-diagnosis")!.markdown);
    const zip = await JSZip.loadAsync((await S.exportPptxBytes(s, "reject", "native")).bytes);
    const series = (await zip.file("ppt/charts/chart1.xml")!.async("string")).split("<c:ser>");
    const fills = (name: string) => {
      const ser = series.find((x) => x.includes(`<c:v>${name}</c:v>`))!;
      return [...new Set([...ser.matchAll(/<c:spPr><a:solidFill><a:srgbClr val="([0-9A-F]{6})"/g)].map((m) => `#${m[1]}`))];
    };
    const [wait, work] = [fills("待ち"), fills("作業")];
    expect([wait.length, work.length]).toEqual([2, 2]); // the highlighted row, and the faded ones
    for (const a of wait) for (const b of work) expect([a, b, tellApart(a, b)]).toEqual([a, b, true]);
  });
});

describe("get_slide_pattern", () => {
  it("lists the menu without an id, returns one page with it, and refuses an unknown one with the ids", () => {
    expect(G.getSlidePattern()).toMatchObject({ patterns: slidePatternMenu() });
    for (const p of SLIDE_PATTERNS) expect(G.getSlidePattern(p.id)).toMatchObject(p);
    const bad = G.getSlidePattern("nope");
    expect(bad).toMatchObject({ ok: false });
    for (const p of SLIDE_PATTERNS) expect((bad as { error: string }).error).toContain(p.id);
  });

  it("bootstrap carries the same menu, before a deck is open", () => {
    const s = S.createSession(null);
    expect(getBootstrap(() => s, undefined, true, null).slidePatterns).toEqual(G.getSlidePattern());
  });
});
