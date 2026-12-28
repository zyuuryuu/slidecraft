/**
 * loose-shape-alt.test.ts — #1120 の続き: 書き出したスライドに、代替テキストも「装飾用」の印も文字も無い図形が残らないこと。
 * PowerPoint のアクセシビリティ チェックが「代替テキストがありません」と数えるのは、一番外側のこの形の図形。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import { JSDOM } from "jsdom";
import JSZip from "jszip";
import { parseMd } from "../src/engine/md-parser";
import { loadTemplate } from "../src/engine/template-loader";
import { generatePptx } from "../src/engine/placeholder-filler";
import { SLIDE_PATTERNS } from "../src/engine/slide-patterns";
import { markLooseShapes } from "../src/engine/figure-alt";

const ROOT = resolve(__dirname, "..");
const BUNDLED = resolve(ROOT, "public/templates/slide");
const COMPANY = resolve(ROOT, "tests/fixtures/templates/Twin_Bunka93897601_TemplateOnly.pptx"); // Office 標準の構成
const TEMPLATES = [...readdirSync(BUNDLED).filter((f) => f.endsWith(".pptx")).sort().map((f) => resolve(BUNDLED, f)), COMPANY];
const sample = (f: string) => readFileSync(resolve(ROOT, "samples", f), "utf8");

interface Shape { slide: number; name: string; descr: string; decorative: boolean; text: string; placeholder: boolean }
async function topShapes(md: string, template: string, charts: "shapes" | "native" = "shapes"): Promise<Shape[]> {
  const deck = parseMd(md);
  const zip = await JSZip.loadAsync(await generatePptx(deck, await loadTemplate(readFileSync(template)), async () => new Uint8Array([1]), { charts }));
  const perSlide = await Promise.all(deck.slides.map(async (_, i) => {
    const doc = new JSDOM(await zip.file(`ppt/slides/slide${i + 1}.xml`)!.async("string"), { contentType: "text/xml" }).window.document;
    return [...doc.getElementsByTagName("p:spTree")[0].children].filter((e) => /^p:(sp|cxnSp|grpSp|pic|graphicFrame)$/.test(e.tagName)).map((e) => {
      const about = e.getElementsByTagName("p:cNvPr")[0];
      return {
        slide: i + 1, name: about.getAttribute("name")!, descr: about.getAttribute("descr") ?? "",
        decorative: about.getElementsByTagName("adec:decorative")[0]?.getAttribute("val") === "1",
        text: e.tagName === "p:sp" ? [...e.getElementsByTagName("a:t")].map((t) => t.textContent).join("").trim() : "",
        placeholder: e.firstElementChild!.getElementsByTagName("p:ph").length > 0,
      };
    });
  }));
  return perSlide.flat();
}
const silent = (shapes: Shape[]) => shapes.filter((s) => !s.descr && !s.decorative && !s.text && !s.placeholder).map((s) => `${s.slide}: ${s.name}`);

const PATTERNS = SLIDE_PATTERNS.map((p) => p.markdown).join("\n\n---\n\n");
const BLOCKS = `# 図形

\`\`\`layout
<div style="display:flex; gap:12px">
<svg viewBox="0 0 100 60" style="width:200px"><path d="M0 0 L100 30 L0 60 Z" fill="var(--accent1)"/></svg>
<svg viewBox="0 0 100 60" style="width:200px"><rect x="5" y="5" width="40" height="40" fill="var(--accent2)"/><circle cx="70" cy="30" r="20" fill="var(--accent1)"/></svg>
<div style="width:4px; background:var(--accent1)"></div>
<div style="background:var(--accent2); padding:12px"><p>受付は 3 日で終わる</p></div>
</div>
\`\`\`

---

# 改善の前後

<!-- before -->
### 従来

- 手作業

<!-- after -->
### 今後

- 自動`;

describe("一番外側の図形すべてに、代替テキストか「装飾用」の印か文字がある", () => {
  describe.each(TEMPLATES.map((t) => [t.split("/").pop()!, t]))("%s", (_name, template) => {
    it.each(["shapes", "native"] as const)("ページのひな形すべて（グラフは %s）", async (charts) => {
      expect(silent(await topShapes(PATTERNS, template, charts))).toEqual([]);
    }, 60_000);
    it("layout ブロックの図・見本の原稿", async () => {
      for (const md of [BLOCKS, sample("manuscript-05-sales-pitch.md"), sample("full/full-01-tech-report.md")]) expect(silent(await topShapes(md, template))).toEqual([]);
    }, 60_000);
  });

  it("文字のある図形と、説明のある図形には「装飾用」を付けない", async () => {
    const shapes = await topShapes(`${PATTERNS}\n\n---\n\n${BLOCKS}`, TEMPLATES[0]);
    expect(shapes.some((s) => s.decorative)).toBe(true);
    expect(shapes.filter((s) => s.decorative && (s.descr || s.text || s.placeholder))).toEqual([]);
  });
});

describe("markLooseShapes", () => {
  const sp = (id: number, inner = "", attrs = "") => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="A &amp; B"${attrs}/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>${inner}</p:sp>`;
  it("まとまりの中・文字入り・枠・説明つきは変えず、残りに一度だけ印を付ける", () => {
    const keep = [
      `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="1" name="g"/></p:nvGrpSpPr><p:grpSp>${sp(2)}</p:grpSp>${sp(3)}</p:grpSp>`,
      sp(4, "<a:t>a</a:t>"), sp(5, "", ` descr="d"`), `<p:sp><p:nvSpPr><p:cNvPr id="6" name="t"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr></p:sp>`,
    ].join("");
    expect(markLooseShapes(keep)).toBe(keep);
    const line = `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="8" name="Rule"></p:cNvPr><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr></p:cxnSp>`;
    const out = markLooseShapes(keep + sp(7, "<a:t> </a:t>") + line);
    expect(out.startsWith(keep)).toBe(true);
    expect(out.match(/adec:decorative /g)).toHaveLength(2);
    expect(out).toContain(`<p:cNvPr id="7" name="A &amp; B"><a:extLst>`);
    expect(markLooseShapes(out)).toBe(out);
  });
});
