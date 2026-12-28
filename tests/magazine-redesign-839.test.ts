/**
 * magazine-redesign-839.test.ts — ビジュアルデッキ「マガジン」を手作りの .pptx から生成テンプレ（MAGAZINE_PRESET）に
 * 作り直した（#839）ときの約束。
 *
 *  (a) 旧手作り版の 14 レイアウトの役割は、すべて新しい名前の受け皿がある（LEGACY_NAMES）。
 *  (b) 旧名で固定した原稿（`<!-- slide: 00_表紙 -->` 等）は黙って落ちず、unknown-layout-pin の警告で案内して自動選択に戻る。
 *  (c) #836: 画像 1 枚＋箇条書きのスライドが旧版では 10_画像３連 に入り本文が欠けた（body-box-overflow）。新版では
 *      本文＋画像のレイアウトに入り、警告が出ない。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { MAGAZINE_PRESET } from "../src/engine/template-presets";
import { createSession, newProject, getDeck, entriesAndBudget, getDiagnostics } from "../src/mcp/session";
import { autoSelectLayout } from "../src/engine/template-loader";

const ROOT = resolve(__dirname, "..");
const SHIPPED = resolve(ROOT, "public/templates/slide/ビジュアルデッキ_マガジン_TemplateOnly.pptx");
const LEGACY = resolve(ROOT, "tests/fixtures/templates/ビジュアルデッキ_マガジン_旧手作り_TemplateOnly.pptx");

/** 旧名 → 新名（PR 本文の対応表と同じ。10_画像３連 は画像つきカードの専用枠が無いため 3 ブロックのカードへ）。 */
const LEGACY_NAMES: Readonly<Record<string, string>> = {
  "00_表紙": "Title.1Title.Single",
  "01_章扉": "Section.1Title.Single",
  "02_ステートメント": "Statement.1Message.Single",
  "03_本文（2カラム）": "Column.2Body.Equal",
  "04_フルブリード画像": "Image.FullBleed+1Caption",
  "05_ビッグナンバー": "KPI.1Value.Single",
  "06_まとめ": "Closing.1Steps.Single+1Notes",
  "07_引用": "Quote.1Message.Single+1Attribution",
  "08_目次": "Summary.1Agenda.Single",
  "09_KPIハイライト": "KPI.3Value.Equal",
  "10_画像３連": "Summary.3Block.Equal",
  "11_プロセス": "Process.4Step.Sequential",
  "12_課題と対策": "Compare.2Option.Versus",
  "13_本文（1カラム）": "Content.1Body.Single",
};

async function layoutNames(path: string): Promise<string[]> {
  const zip = await JSZip.loadAsync(readFileSync(path));
  const files = Object.keys(zip.files).filter((n) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(n));
  return Promise.all(files.map(async (n) => /<p:cSld name="([^"]*)"/.exec(await zip.file(n)!.async("string"))![1]));
}

async function open(path: string, md: string) {
  const s = createSession();
  await newProject(s, new Uint8Array(readFileSync(path)), md);
  return s;
}

describe("#839 (a) 旧手作り版の役割はすべて受け皿がある", () => {
  it("LEGACY_NAMES の左辺は旧版のレイアウトを過不足なく覆う", async () => {
    expect((await layoutNames(LEGACY)).sort()).toEqual(Object.keys(LEGACY_NAMES).sort());
  });
  it("右辺はすべて新版にある", async () => {
    const shipped = await layoutNames(SHIPPED);
    for (const [old, now] of Object.entries(LEGACY_NAMES)) {
      expect(MAGAZINE_PRESET.layouts, old).toContain(now);
      expect(shipped, old).toContain(now);
    }
  });
});

describe("#839 (b) 旧名の固定は警告つきで自動選択に戻る（黙って落とさない）", () => {
  it("<!-- slide: 13_本文（1カラム） --> は unknown-layout-pin", async () => {
    const s = await open(SHIPPED, "<!-- slide: 13_本文（1カラム） -->\n# 見出し\n\n- 本文");
    const ids = getDiagnostics(s).issues.filter((i) => i.slideIndex === 0).map((i) => i.id);
    expect(ids).toContain("unknown-layout-pin");
  });
});

describe("#836 (c) 画像 1 枚＋箇条書きは本文＋画像のレイアウトに入り、本文が欠けない", () => {
  const cases: [string, number][] = [
    ["manuscript-05-sales-pitch.md", 4],
    ["manuscript-05-sales-pitch.md", 10],
    ["manuscript-07-campaign.md", 4],
  ];
  for (const [file, index] of cases) {
    it(`${file}#${index}`, async () => {
      const md = readFileSync(resolve(ROOT, "samples", file), "utf8");
      const s = await open(SHIPPED, md);
      const d = getDeck(s);
      expect(autoSelectLayout(d.slides[index], index, d.slides.length, entriesAndBudget(s).entries)).toBe("Media.1Body+1Image");
      expect(getDiagnostics(s).issues.filter((i) => i.id === "body-box-overflow")).toEqual([]);
    });
  }
  it("旧版でも同じスライドはもう 10_画像３連（グループ用）に入らない（選択側の修正は image-pick-group-836）", async () => {
    const md = readFileSync(resolve(ROOT, "samples/manuscript-07-campaign.md"), "utf8");
    const s = await open(LEGACY, md);
    const d = getDeck(s);
    expect(autoSelectLayout(d.slides[4], 4, d.slides.length, entriesAndBudget(s).entries)).toBe("13_本文（1カラム）");
  });
});
