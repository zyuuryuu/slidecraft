/**
 * chapter-readout-1020.test.ts — #1020: 章扉を 1 枚だけ読み出し、そのまま書き戻しても、副題と章一覧が残る。
 *
 * 原因: 1 枚の読み出しが auto の章扉を `Section.1Title.Single` に固定していた。固定された章扉には、書き出しで
 * 章一覧が入らず、副題の枠も無いので、両方が PPTX から消えていた。読み出しは AI（MCP）・画面の 1 枚編集・
 * 協働ホストへの送信・refine が使う。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import * as S from "../src/mcp/session";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { autoSelectLayout, loadTemplate } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { readoutLayout } from "../src/engine/readout-layout";
import { previewRoutedEdit, routeSlideEdit } from "../src/engine/slide-edit-route";

const ROOT = resolve(__dirname, "..");
const TEMPLATES = resolve(ROOT, "public/templates/slide");
const FILES = readdirSync(TEMPLATES).filter((f) => f.endsWith(".pptx")).sort();
const PITCH = "セールスピッチ_Pitch_TemplateOnly.pptx";
const bytes = (f: string) => readFileSync(resolve(TEMPLATES, f));

const CHAPTERS: Record<string, string> = {
  副題つき: "<!-- section -->\n# 導入の章\n## 副題の行",
  題名だけ: "<!-- section -->\n# 比べる章",
  本文つき: "<!-- section -->\n# 本文のある章\n\n- 著者の本文",
  ノートつき: "<!-- section -->\n# ノートの章\n## 二つ目の副題\n\n<!-- notes -->\n話すこと",
  締めの言葉: "<!-- section -->\n# ご清聴ありがとうございました\n## 質問はこちら",
};
const DECK = `# 表紙\n\n---\n\n${Object.values(CHAPTERS).map((c) => `${c}\n\n---\n\n# 中身\n\n- 要点`).join("\n\n---\n\n")}\n\n---\n\n<!-- section -->\n# 最後の章\n## 最後の副題`;

async function open(file: string, md = DECK) {
  const s = S.createSession(null);
  await S.newProject(s, bytes(file), md);
  return s;
}
const chaptersOf = (s: S.Session) => S.getDeck(s).slides.flatMap((sl, i) => (sl.sectionBreak ? [i] : []));

/** 書き出した PPTX の、スライドごとのレイアウト番号と文字。 */
async function exported(s: S.Session): Promise<string[]> {
  const z = await JSZip.loadAsync((await S.exportPptxBytes(s, "skip")).bytes);
  const read = (p: string) => z.file(p)!.async("string");
  return Promise.all(S.getDeck(s).slides.map(async (_, i) => {
    const layout = (await read(`ppt/slides/_rels/slide${i + 1}.xml.rels`)).match(/slideLayouts\/(slideLayout\d+)\.xml/)![1];
    const text = [...(await read(`ppt/slides/slide${i + 1}.xml`)).matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]);
    return `${layout}: ${text.join("|")}`;
  }));
}

describe("#1020 章扉の読み出し → そのまま書き戻し", () => {
  for (const file of FILES) {
    it(`${file}: PPTX の文字とレイアウトが変わらない`, async () => {
      const s = await open(file);
      const before = await exported(s);
      expect(before[1]).toContain("副題の行");
      expect(before[1]).toContain("比べる章"); // 章一覧
      const chapters = chaptersOf(s);
      expect(chapters).toHaveLength(6);
      for (const i of chapters) {
        const r = S.applySlideMarkdown(s, i, S.getSlideMarkdown(s, i));
        expect(r).toMatchObject({ ok: true, changed: false });
      }
      expect(await exported(s)).toEqual(before);
    });

    it(`${file}: 1 枚の読み出しは、デッキ全体の読み出しのその章扉と同じ`, async () => {
      const s = await open(file);
      const chunks = S.getDeckMarkdown(s).split(/\n+---\n+/).map((c) => c.trim());
      for (const i of chaptersOf(s)) expect(S.getSlideMarkdown(s, i).trim()).toBe(chunks[i]);
    });
  }

  it("著者がレイアウトを指定した章扉は、その指定を読み出す", async () => {
    const s = await open(PITCH, "# 表紙\n\n---\n\n<!-- section -->\n<!-- slide: Section.1Title.Single -->\n# 第一章\n\n---\n\n# 中身\n\n- 要点");
    expect(S.getSlideMarkdown(s, 1)).toContain("<!-- slide: Section.1Title.Single -->");
  });

  it("章扉でないスライドの読み出しは変えない（書き出しと同じレイアウトに固定する）", async () => {
    const catalog = buildCatalog(await loadTemplate(bytes(PITCH)));
    const { slides } = parseMd(readFileSync(resolve(ROOT, "samples/sample-deck.md"), "utf8"), catalog);
    slides.forEach((sl, i) => {
      if (!sl.sectionBreak) expect(readoutLayout(sl, i, slides.length, catalog)).toBe(autoSelectLayout(sl, i, slides.length, catalog));
    });
  });

  it("AI の編集のプレビューも、章扉にレイアウトの指定を足さない", async () => {
    const tpl = await loadTemplate(bytes(PITCH));
    const catalog = buildCatalog(tpl);
    const ctx = { index: 1, total: 3, catalog, tpl: { catalog, layouts: tpl.layouts } };
    const old = parseMd(CHAPTERS.副題つき, catalog).slides[0];
    const raw = serializeMd({ slides: [old] }, ctx.tpl);
    expect(previewRoutedEdit(old, raw, routeSlideEdit(old, raw, { tpl: ctx.tpl }), ctx)!.afterMd).toBe(raw);
    expect(raw).not.toContain("<!-- slide:");
  });
});
