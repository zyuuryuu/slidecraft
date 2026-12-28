/**
 * overflow-diagnostics-870-985.test.ts — 診断が、書き出しと同じスライド・同じ枠を見ていることを守る。
 *
 * #870: 副題つきの章扉で「副題が消える」と誤って警告していた。書き出しは章一覧つきの章扉（SectionNav）に置いて
 *       副題を残すのに、診断は章一覧を入れる前のスライドで別のレイアウトを選んでいた。
 * #985: KPI・手順・比較・カードの組は、本文が枠からはみ出しても警告が出なかった（測っていなかった）。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import * as S from "../src/mcp/session";
import { getSlide } from "../src/mcp/reads";

const ROOT = resolve(__dirname, "..");
const TEMPLATES = resolve(ROOT, "public/templates/slide");
const FILES = readdirSync(TEMPLATES).filter((f) => f.endsWith(".pptx")).sort();
const PITCH = "セールスピッチ_Pitch_TemplateOnly.pptx";
const SAMPLE = readFileSync(resolve(ROOT, "samples/sample-deck.md"), "utf8");

async function open(file: string, md: string) {
  const s = S.createSession(null);
  await S.newProject(s, readFileSync(resolve(TEMPLATES, file)), md);
  return s;
}
const issuesOf = (s: S.Session, id: string) => S.getDiagnostics(s).issues.filter((i) => i.id === id);

/** 書き出した PPTX の、スライドごとのレイアウト名と文字。 */
async function exported(s: S.Session): Promise<{ layout: string; text: string }[]> {
  const z = await JSZip.loadAsync((await S.exportPptxBytes(s, "skip")).bytes);
  const read = (p: string) => z.file(p)!.async("string");
  return Promise.all(S.getDeck(s).slides.map(async (_, i) => {
    const layout = (await read(`ppt/slides/_rels/slide${i + 1}.xml.rels`)).match(/slideLayouts\/(slideLayout\d+\.xml)/)![1];
    return {
      layout: (await read(`ppt/slideLayouts/${layout}`)).match(/<p:cSld name="([^"]*)"/)![1],
      text: [...(await read(`ppt/slides/slide${i + 1}.xml`)).matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(""),
    };
  }));
}

describe("#870 副題つきの章扉", () => {
  for (const file of FILES) {
    it(`${file}: sample-deck の副題は PPTX に残り、消えるという警告は出ない`, async () => {
      const s = await open(file, SAMPLE);
      const out = await exported(s);
      const chapters = S.getDeck(s).slides.flatMap((sl, i) => (sl.sectionBreak ? [i] : []));
      expect(chapters).toHaveLength(2);
      expect(issuesOf(s, "unbound-content").filter((i) => chapters.includes(i.slideIndex))).toEqual([]);
      for (const i of chapters) {
        const subtitle = S.getDeck(s).slides[i].placeholders.find((p) => p.idx === "16")!.paragraphs[0].segments[0].text;
        expect(out[i].text).toContain(subtitle.replace(/&/g, "&amp;"));
      }
      // AI が読むレイアウト名（get_slide）も、書き出したものと同じ
      expect(out.map((o) => o.layout)).toEqual(out.map((_, i) => getSlide(s, i).resolvedLayout));
    });
  }

  it("診断の文に出るレイアウト名は、書き出したレイアウト名と同じ（章が多くて章一覧があふれるとき）", async () => {
    const chapters = Array.from({ length: 24 }, (_, k) => `<!-- section -->\n# 第 ${k + 1} の章\n\n---\n\n# 中身 ${k + 1}\n\n- 要点`);
    const s = await open(PITCH, `# 表紙\n\n---\n\n${chapters.join("\n\n---\n\n")}`);
    const first = issuesOf(s, "body-overflow").find((i) => i.slideIndex === 1)!; // the page's one running text
    const layout = (await exported(s))[1].layout;
    expect(layout).toBe("SectionNav.1TitleList.Single");
    expect(first.message).toContain(`レイアウト（${layout}）`);
  });

  it("章扉のレイアウトを指定して副題の枠が無いときは、説明の枠に入れて出し、消えるとは言わない（#1110）", async () => {
    const s = await open(PITCH, "# 表紙\n\n---\n\n<!-- section -->\n<!-- slide: Section.1Title.Single -->\n# 第一章\n## 残る副題\n\n---\n\n# 中身\n\n- 要点");
    expect(issuesOf(s, "unbound-content")).toEqual([]);
    expect(issuesOf(s, "field-row-rescued").map((i) => i.slideIndex)).toEqual([1]);
    expect((await exported(s))[1].text).toContain("残る副題");
  });
});

describe("#985 組の枠からのはみ出し", () => {
  const LONG = Array.from({ length: 14 }, (_, k) => `- 枠を明らかに超える長い説明の文をここに書いて確かめる ${k + 1}`).join("\n");
  /** `at` 番目の項目だけ中身を差し替えた 3 項目（比較は 2 項目）のスライド。 */
  const deck = (kind: string, at: number, head: string, body: string) => {
    const items = Array.from({ length: kind === "compare" ? 2 : 3 }, (_, k) => {
      const [h, b] = k === at ? [head, body] : [`項目 ${k + 1}`, "- 短い説明"];
      return `<!-- ${kind} -->\n### ${h}\n${kind === "kpi" ? "- 42%\n" : ""}${b}`;
    });
    return `# 表紙\n\n---\n\n# 組のスライド\n\n${items.join("\n\n")}\n\n---\n\n# 終わり\n\n- 要点`;
  };

  for (const file of FILES) {
    for (const kind of ["kpi", "step", "compare", "card"]) {
      it(`${file} ${kind}: 超えた枠の分だけ 1 件・収まれば 0 件`, async () => {
        const over = issuesOf(await open(file, deck(kind, 1, "項目", LONG)), "body-box-overflow");
        expect(over.map((i) => [i.slideIndex, i.level])).toEqual([[1, "warn"]]);
        expect(over[0].message).toMatch(/^本文が/);
        expect(issuesOf(await open(file, deck(kind, 1, "項目", "- 短い説明")), "body-box-overflow")).toEqual([]);
      });
    }

    it(`${file}: 枠を 3 行まで高くしても入らない手順名は「見出し」として 1 件、2 行に折れて入る手順名は 0 件`, async () => {
      expect(issuesOf(await open(file, deck("step", 1, "確認の手順と記録の様式", "- 短い説明")), "body-box-overflow")).toEqual([]);
      const over = issuesOf(await open(file, deck("step", 1, "一行には収まらないとても長い手順の名前を付けた場合の見出し".repeat(2), "- 短い説明")), "body-box-overflow");
      expect(over.map((i) => i.slideIndex)).toEqual([1]);
      expect(over[0].message).toMatch(/^見出しが/);
    });
  }

  it("KPI の値の枠は、これまでどおり kpi-value-overflow だけが見る", async () => {
    const s = await open(PITCH, deck("kpi", 1, "項目", "- 短い説明").replace("- 42%\n- 短い", "- 1,234,567,890 百万円の見込み\n- 短い"));
    expect(issuesOf(s, "kpi-value-overflow")).toHaveLength(1);
    expect(issuesOf(s, "body-box-overflow")).toEqual([]);
  });
});
