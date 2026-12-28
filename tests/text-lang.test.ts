/** 書き出すすべての文字に言語が付く。日本語に ja-JP が無いと、PowerPoint は行を「、」「。」で始める。 */
import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import * as S from "../src/mcp/session";
import { templateLang, withLanguages } from "../src/engine/text-lang";

const TPL = resolve(__dirname, "../public/templates/slide");
const JA = `lang="ja-JP" altLang="en-US"`;
const EN = `lang="en-US"`;
const run = (t: string, pr = "") => `<a:r>${pr}<a:t>${t}</a:t></a:r>`;
const said = (t: string, lang: string) => run(t, `<a:rPr ${lang}/>`);

describe("withLanguages", () => {
  it("日本語・英字だけ・数字だけの文字を書き分ける", () => {
    expect(withLanguages(`<a:p>${run("売上は、")}${run("SaaS")}${run("120%")}${run("R&amp;D")}<a:endParaRPr dirty="0"/></a:p>`))
      .toBe(`<a:p>${said("売上は、", JA)}${said("SaaS", EN)}${said("120%", JA)}${said("R&amp;D", EN)}<a:endParaRPr ${EN} dirty="0"/></a:p>`);
    expect(withLanguages(`<a:p>${run("3 &amp; 4")}</a:p>`)).toBe(`<a:p>${said("3 &amp; 4", EN)}</a:p>`);
  });

  it("すでに書いてある指定は文字に合わせて直し、2 回かけても変わらない", () => {
    const once = withLanguages(`<a:p>${run("売上", `<a:rPr lang="en-US" sz="1800"><a:solidFill/></a:rPr>`)}${run("Sales", `<a:rPr lang="ja-JP" altLang="en-US" b="1"/>`)}</a:p>`);
    expect(once).toBe(`<a:p>${run("売上", `<a:rPr ${JA} sz="1800"><a:solidFill/></a:rPr>`)}${run("Sales", `<a:rPr ${EN} b="1"/>`)}</a:p>`);
    expect(withLanguages(once)).toBe(once);
  });

  it("改行・ページ番号にも付け、文字の無い段落はそのまま", () => {
    expect(withLanguages(`<a:p>${run("上")}<a:br/>${run("下")}</a:p>`)).toBe(`<a:p>${said("上", JA)}<a:br><a:rPr ${JA}/></a:br>${said("下", JA)}</a:p>`);
    expect(withLanguages(`<a:p><a:fld id="{1}" type="slidenum"><a:rPr lang="ja-JP"/><a:t>3</a:t></a:fld></a:p>`)).toContain(`<a:rPr ${EN}/><a:t>3`);
    expect(withLanguages(`<a:p><a:endParaRPr lang="en-US"/></a:p>`)).toBe(`<a:p><a:endParaRPr lang="en-US"/></a:p>`);
  });

  it("英語はテンプレートの英語に合わせる", () => {
    const uk = `<a:rPr lang="en-GB"/><a:rPr lang="ja-JP"/><a:rPr lang="ja-JP"/><a:rPr lang="en-GB"/><a:rPr lang="en-US"/>`;
    expect(templateLang(uk)).toBe("en-GB");
    expect(templateLang(`<a:rPr lang="ja-JP"/>`)).toBe("en-US");
    expect(withLanguages(`<a:p>${run("Colour")}${run("色")}</a:p>`, "en-GB")).toBe(`<a:p>${said("Colour", `lang="en-GB"`)}${said("色", `lang="ja-JP" altLang="en-GB"`)}</a:p>`);
  });
});

const DECK = `# 四半期の報告
> 要点を 3 つ

---

# Results 概要

- 売上は、**120%** に伸びた。SaaS が中心
  1. 内訳を確かめる
- English only line

<!-- note -->
話す内容、その 1。

---

# 表とグラフ

| 指標 | Q1 |
|---|---|
| **売上** 高 | 120 |

---

# Chart

\`\`\`diagram
type: pie
pie: { style: doughnut, center: 合計 }
nodes:
  - { id: a, label: 国内, value: 60 }
  - { id: b, label: Overseas, value: 40 }
\`\`\`
`;

describe("書き出した PPTX", () => {
  it.each(readdirSync(TPL).filter((f) => f.endsWith(".pptx")))("%s: 本文・題名・表・図・ノートのすべての文字に言語がある", async (file) => {
    const s = S.createSession(null);
    await S.newProject(s, readFileSync(resolve(TPL, file)), DECK);
    const zip = await JSZip.loadAsync((await S.exportPptxBytes(s)).bytes);
    const parts = Object.keys(zip.files).filter((p) => /^ppt\/(?:slides|notesSlides|charts|drawings)\/[^/]+\.xml$/.test(p));
    expect(parts.some((p) => p.includes("notesSlides"))).toBe(true);
    let japanese = 0;
    for (const part of parts) {
      for (const [r] of (await zip.file(part)!.async("string")).matchAll(/<a:(r|fld)\b[^>]*>[\s\S]*?<\/a:\1>/g)) {
        const text = r.match(/<a:t>([^<]*)/)?.[1] ?? "";
        const lang = r.match(/<a:rPr\b[^>]*\blang="([^"]+)"/)?.[1];
        expect([part, text, lang]).toEqual([part, text, expect.any(String)]);
        if (/[、。ぁ-ヺ一-鿿]/.test(text)) { japanese++; expect([text, lang]).toEqual([text, "ja-JP"]); }
        if (/^[A-Za-z ]+$/.test(text)) expect([text, lang]).toEqual([text, "en-US"]);
      }
    }
    expect(japanese).toBeGreaterThan(8);
  });
});
