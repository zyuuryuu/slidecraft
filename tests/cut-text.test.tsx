// @vitest-environment jsdom
/**
 * cut-text.test.tsx — スライドを勝手に分けないので（ADR-0053）、長い文字はページの下端を越える。PDF・PNG・HTML では
 * その先が見えないため、書き出したときに、どのスライドかを一度だけ知らせる。
 */
import { describe, it, expect, vi, beforeEach, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import i18n from "../src/i18n";
import * as S from "../src/mcp/session";
import { leftOut } from "../src/mcp/left-out";
import { cutTextSlides } from "../src/engine/cut-text";
import { parseMd } from "../src/engine/md-parser";
import { buildCatalog, type LayoutCatalog } from "../src/engine/template-catalog";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";
import ReviewBar from "../src/components/ReviewBar";
import { offersTidy, reviseDiagnostics, tidyManuscript } from "../src/components/useDeckRevise";

vi.mock("../src/ipc/commands", async (orig) => ({ ...(await orig<object>()), saveBinaryFile: async () => true, saveTextFile: async () => true }));
vi.mock("../src/components/deck-html-export", () => ({ renderDeckToHtml: async () => "<html></html>" }));
vi.mock("../src/ipc/print-pdf", () => {
  const file = async () => ({ kind: "file", bytes: new Uint8Array([1]) });
  return { printHtmlAsPdf: file, printHtmlAsPngZip: file };
});
import { useDeckIO } from "../src/components/useDeckIO";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx"));
const TECH = readFileSync(resolve(DIR, "技術報告_スタンダード水色_TemplateOnly.pptx"));
const items = (n: number) => Array.from({ length: n }, (_, i) => `- 項目${i + 1}番の短い説明`).join("\n");
const rows = (n: number) => `| 項目 | 内容 |\n| --- | --- |\n${Array.from({ length: n }, (_, i) => `| 行${i + 1} | 内容${i + 1} |`).join("\n")}`;
const code = (n: number) => `\`\`\`text\n${Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n")}\n\`\`\``;
const deckOf = (body: string) => `# 表紙\n\n---\n\n# 本文\n\n${body}\n\n---\n\n# まとめ\n\n- 次の一歩`;
const BAD = "```diagram\ntype: xychart\nnodes: []\nxychart:\n  categories: [4月]\n  series:\n    - {kind: bar, name: 売上, values: [\"1,200\"]}\n```";

let tpl: TemplateData;
let catalog: LayoutCatalog;
beforeAll(async () => { tpl = await loadTemplate(TECH); catalog = buildCatalog(tpl); });
beforeEach(async () => { await i18n.changeLanguage("ja"); });

describe("文字がページの下端で切れるスライド", () => {
  it.each(FILES)("%s: 切れる 1 枚だけを挙げ、収まるスライドは挙げない", async (f) => {
    const t = await loadTemplate(readFileSync(resolve(DIR, f)));
    const c = buildCatalog(t);
    const cut = (body: string) => cutTextSlides(parseMd(deckOf(body), c), t, c);
    for (const long of [items(80), rows(60), code(80)]) expect(cut(long)).toEqual([1]);
    for (const short of [items(4), rows(4), code(4)]) expect(cut(short)).toEqual([]);
  });

  it("枠からはみ出しても、ページの中に見えているうちは挙げない", () => {
    const over = Array.from({ length: 30 }, (_, i) => i + 1).map((n) => {
      const deck = parseMd(deckOf(rows(n)), catalog);
      return { warned: reviseDiagnostics(deck, catalog, tpl).some((d) => d.id === "table-overflow"), cut: cutTextSlides(deck, tpl, catalog).length > 0 };
    });
    expect(over.some((o) => o.warned && !o.cut)).toBe(true);
    expect(over.filter((o) => o.cut && !o.warned)).toEqual([]); // 切れるスライドには、いつも課題の警告も付く
  });
});

describe("AI の書き出しの返事", () => {
  const reply = async (md: string) => {
    const s = S.createSession(null);
    await S.newProject(s, TECH, md);
    return leftOut(s);
  };
  it("切れるスライドの番号と、短い説明を 1 つだけ返す", async () => {
    const r = await reply(deckOf(items(80)));
    expect(r).toEqual({ cutText: { slides: [1], note: expect.stringContaining("途中で切れている") } });
  });
  it("何も欠けないときは、何も足さない", async () => expect(await reply(deckOf(items(4)))).toEqual({}));
  it.each(["pdf", "png"])("export_%s が返す", (kind) =>
    expect(readFileSync(resolve(__dirname, `../src/mcp/${kind}-export.ts`), "utf8")).toContain("...leftOut(s)"));
});

describe("アプリの書き出し", () => {
  async function io(md: string) {
    const notify = vi.fn();
    let api!: ReturnType<typeof useDeckIO>;
    const deck = parseMd(md, catalog);
    const none = () => {};
    function Probe() {
      api = useDeckIO({ mdText: md, deck, templateData: tpl, catalog, parseMdText: none, setMdText: none, setParseError: none, notify, templateName: "", filePath: "資料.scft", setFilePath: none, onSaved: none, openDoc: () => "", docs: [], activeId: "", switchDoc: none });
      return null;
    }
    await act(async () => createRoot(document.createElement("div")).render(<Probe />));
    return { notify, call: (f: (a: typeof api) => unknown) => act(async () => { await f(api); }) };
  }

  it("PDF と HTML: 一度だけ知らせ、そのスライドへ移る", async () => {
    for (const [format, go] of [["PDF", (a) => a.handleExportPdf()], ["HTML", (a) => a.handleExportHtml()]] as [string, (a: ReturnType<typeof useDeckIO>) => unknown][]) {
      const { notify, call } = await io(deckOf(items(80)));
      await call(go);
      expect(notify).toHaveBeenCalledExactlyOnceWith(expect.stringContaining(`スライド 2 の文字が下にはみ出し、書き出した ${format} では途中で切れています`), 1);
    }
  });

  it("正しくない図もあるときは、1 つの知らせにまとめる", async () => {
    const { notify, call } = await io(`${deckOf(items(80))}\n\n---\n\n# 売上\n\n${BAD}`);
    await call((a) => a.handleExportPdf());
    expect(notify).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/スライド 4 の図は、誤りがあるため[^]*スライド 2 の文字が/), 1);
  });

  it("切れないときは、何も言わない", async () => {
    const { notify, call } = await io(deckOf(items(4)));
    await call((a) => a.handleExportPdf());
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("1 枚に入った長い原稿の警告から「原稿を整形」へ進む", () => {
  const RAW = `# 企画書\n\n${["背景", "目的", "進め方"].map((h) => `## ${h}\n\n${items(20)}`).join("\n\n")}`;
  const offered = (md: string) => offersTidy(parseMd(md, catalog), catalog, tpl);

  it("見出しで分けられる 1 枚の原稿だけに出し、押すと見出しごとに分かれる", async () => {
    expect(offered(RAW)).toBe(true);
    expect(parseMd(await tidyManuscript(RAW, catalog, tpl), catalog).slides.length).toBeGreaterThanOrEqual(4);
    expect(offered(`# 一つだけ\n\n${items(80)}`)).toBe(false); // 分ける見出しがない
    expect(offered(deckOf(items(80)))).toBe(false); // もう分けてある
  });

  it("「収まらない」の行にボタンが出る", async () => {
    const onTidy = vi.fn();
    const issues = reviseDiagnostics(parseMd(RAW, catalog), catalog, tpl).filter((d) => d.level === "warn");
    const host = document.createElement("div");
    await act(async () => createRoot(host).render(<ReviewBar warnIssues={issues} tipIssues={[]} onJump={() => {}} onFixDeterministic={() => {}} onTidy={onTidy} />));
    await act(async () => host.querySelector("button")!.click());
    await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("原稿を整形"))!.click());
    expect(onTidy).toHaveBeenCalledOnce();
  });
});
