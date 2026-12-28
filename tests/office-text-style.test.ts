/**
 * office-text-style.test.ts — テンプレートの文字の大きさ・色・太字・揃えを、PowerPoint の読み方で確かめる。
 *
 * LibreOffice とこのアプリの読み手は、Office が無視する書き方（lstStyle の defPPr・[MS-OI29500] 2.1.1383）も読む。
 * そのため、見た目の確認では気づけなかった。ここでは Office と同じ継承だけを辿る小さな読み手を別に置き、
 * loadTemplate（プレビュー・診断が読む値）と一致することを、出荷する全テンプレートの全部の枠で見張る。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { loadTemplate, type PlaceholderInfo } from "../src/engine/template-loader";
import { repairDefPPr, repairOwnLayout } from "../src/engine/lststyle-level1";
import * as S from "../src/mcp/session";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const bytesOf = (f: string) => new Uint8Array(readFileSync(resolve(DIR, f)));
const TITLE_TYPES = ["title", "ctrTitle"];

interface TextStyle { fontSize?: number; fontColor?: string; bold?: boolean; align?: string; fontName?: string; eaFontName?: string }

/** `<a:lvlNpPr>` に書いてある値だけ。defPPr は見ない。 */
function levelProps(listStyle: string, level: number): TextStyle {
  const m = new RegExp(`<a:lvl${level}pPr\\b([^>]*?)(?:/>|>([\\s\\S]*?)</a:lvl${level}pPr>)`).exec(listStyle);
  if (!m) return {};
  const r = /<a:defRPr\b([^>]*?)(?:\/>|>([\s\S]*?)<\/a:defRPr>)/.exec(m[2] ?? "");
  const out: TextStyle = {};
  const set = <K extends keyof TextStyle>(k: K, v: TextStyle[K] | undefined) => { if (v !== undefined) out[k] = v; };
  const sz = /\bsz="(\d+)"/.exec(r?.[1] ?? "")?.[1];
  set("fontSize", sz ? Number(sz) / 100 : undefined);
  set("fontColor", /srgbClr val="(\w{6})"/.exec(r?.[2] ?? "")?.[1]);
  const b = /\bb="([01])"/.exec(r?.[1] ?? "")?.[1];
  set("bold", b === undefined ? undefined : b === "1");
  set("align", /\balgn="(\w+)"/.exec(m[1])?.[1]);
  set("fontName", /<a:latin typeface="([^"]+)"/.exec(r?.[2] ?? "")?.[1]);
  set("eaFontName", /<a:ea typeface="([^"]+)"/.exec(r?.[2] ?? "")?.[1]);
  return out;
}

/** Office の継承: マスターの titleStyle / bodyStyle → レイアウトの枠の lstStyle。同じ段どうしだけが継承する。
 *  どこにも無い色と書体は、presentation の既定 ＝ テーマの本文の文字色と本文書体。 */
function officeStyle(master: string, theme: string, ph: PlaceholderInfo, level: number): TextStyle {
  const tag = TITLE_TYPES.includes(ph.type) ? "titleStyle" : "bodyStyle";
  const base = new RegExp(`<p:${tag}>[\\s\\S]*?</p:${tag}>`).exec(master)![0];
  const own = /<a:lstStyle>[\s\S]*?<\/a:lstStyle>/.exec(ph.shapeXml)?.[0] ?? "";
  const fallback = { fontColor: /<a:dk1>\s*<a:srgbClr val="(\w{6})"/.exec(theme)?.[1], bold: false, align: "l", fontName: /<a:minorFont>[\s\S]*?<a:latin typeface="([^"]*)"/.exec(theme)?.[1] };
  return { ...fallback, ...levelProps(base, level), ...levelProps(own, level) };
}

async function partsOf(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes);
  const text = (p: string) => zip.file(p)!.async("string");
  return { zip, text, master: await text("ppt/slideMasters/slideMaster1.xml"), theme: await text("ppt/theme/theme1.xml") };
}

describe.each(FILES)("%s", (file) => {
  it("全部の枠で、Office の読み方と loadTemplate の値が一致する", async () => {
    const bytes = bytesOf(file);
    const { master, theme } = await partsOf(bytes);
    const t = await loadTemplate(bytes);
    const bad: string[] = [];
    for (const l of t.layouts) for (const ph of l.placeholders) {
      const { fontSize, fontColor, bold, align, fontName, eaFontName } = ph.style;
      const want = { fontSize, fontColor, bold, align, fontName, eaFontName }; // 日本語の書体には既定が無い＝書いてあること
      const got = officeStyle(master, theme, ph, 1);
      for (const k of Object.keys(want) as (keyof typeof want)[]) if (want[k] !== got[k]) bad.push(`${l.name} ${ph.name} ${k}: アプリ ${want[k]} / Office ${got[k]}`);
    }
    expect(bad).toEqual([]);
  });

  it("入れ子の段の大きさと色も一致する", async () => {
    const bytes = bytesOf(file);
    const { master, theme } = await partsOf(bytes);
    const bad: string[] = [];
    for (const l of (await loadTemplate(bytes)).layouts) for (const ph of l.placeholders) {
      if (TITLE_TYPES.includes(ph.type)) continue;
      for (const level of [2, 3, 4]) {
        const got = officeStyle(master, theme, ph, level);
        if (got.fontSize !== ph.style.levelFontSizes?.[level - 2]) bad.push(`${l.name} ${ph.name} lvl${level}: ${ph.style.levelFontSizes?.[level - 2]} / ${got.fontSize}`);
        if (got.fontName !== ph.style.fontName || got.eaFontName !== ph.style.eaFontName) bad.push(`${l.name} ${ph.name} lvl${level}: ${ph.style.eaFontName} / ${got.eaFontName}`);
        if (got.fontColor !== ph.style.fontColor) bad.push(`${l.name} ${ph.name} lvl${level}: ${ph.style.fontColor} / ${got.fontColor}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it("どのレイアウトにも、PowerPoint が題名と認識する枠がある（サムネイル・アウトライン・読み上げ）", async () => {
    const t = await loadTemplate(bytesOf(file));
    expect(t.layouts.filter((l) => l.placeholders.filter((p) => TITLE_TYPES.includes(p.type)).length !== 1).map((l) => l.name)).toEqual([]);
  });

  it("書き出した資料のどのパートにも、体裁を持つ defPPr が無い", async () => {
    const s = S.createSession(null);
    await S.newProject(s, bytesOf(file), "# 表紙\n\n副題\n\n---\n\n# 効果\n\n<!-- kpi -->\n### 作業\n420時間\n\n<!-- kpi -->\n### 部署\n12部署\n\n<!-- kpi -->\n### 資料\n98%");
    const { zip, text } = await partsOf((await S.exportPptxBytes(s)).bytes);
    for (const p of Object.keys(zip.files).filter((n) => n.endsWith(".xml"))) expect(await text(p), p).not.toMatch(/<a:defPPr\b/);
  });
});

describe("0.6.0 までに作ったテンプレート", () => {
  /** 直す前の内蔵テンプレートそのもの（書き方は 0.6.0 と同じ）。 */
  const oldBytes = (name: string) => new Uint8Array(readFileSync(resolve(__dirname, `fixtures/old-templates/${name}.pptx`)));

  /** 作成者を変えると、開くときの修復が掛からない＝アプリがこれまで見せていた体裁が読める。 */
  async function unrepaired(old: Uint8Array) {
    const { zip, text } = await partsOf(old);
    zip.file("docProps/core.xml", (await text("docProps/core.xml")).replace("SlideCraft</dc:creator>", "ACME</dc:creator>"));
    return loadTemplate(await zip.generateAsync({ type: "uint8array" }));
  }

  it.each(["Pitch", "Executive"])("%s: 開くだけで、これまでアプリが見せていた体裁を PowerPoint も読むようになる", async (name) => {
    const old = oldBytes(name);
    expect(await (await partsOf(old)).text("ppt/slideLayouts/slideLayout1.xml")).toContain("<a:defPPr");
    const [a, before] = [await loadTemplate(old), await unrepaired(old)];
    const values = (t: typeof a) => t.layouts.flatMap((l) => l.placeholders.map(({ name: ph, style: { x, y, w, h, fontSize, fontColor, bold, align, fontName } }) => ({ l: l.name, ph, x, y, w, h, fontSize, fontColor, bold, align, fontName })));
    expect(values(a)).toEqual(values(before));
    const { theme, master } = await partsOf(old);
    for (const l of a.layouts) for (const ph of l.placeholders) {
      const { fontSize, fontColor, bold, align, fontName } = ph.style;
      expect(officeStyle(master, theme, ph, 1)).toEqual({ fontSize, fontColor, bold, align, fontName });
      expect(await a.zip.file(`ppt/slideLayouts/slideLayout${l.index}.xml`)!.async("string")).toContain(ph.shapeXml.slice(0, 200)); // 書き出しは template.zip を写す
    }
  });

  it("社外のテンプレートは書き換えない", async () => {
    const t = await unrepaired(oldBytes("Pitch"));
    expect(await t.zip.file("ppt/slideLayouts/slideLayout1.xml")!.async("string")).toContain("<a:defPPr");
  });

  it("lvl1pPr を持つ lstStyle と、直すものの無い XML はそのまま", () => {
    const xml = '<a:lstStyle><a:defPPr><a:defRPr sz="900"></a:defRPr></a:defPPr><a:lvl1pPr><a:defRPr sz="1000"/></a:lvl1pPr></a:lstStyle><a:lstStyle/>';
    expect(repairDefPPr(xml)).toBe(xml);
    expect(repairOwnLayout(xml, "")).toBe(xml);
  });
});
