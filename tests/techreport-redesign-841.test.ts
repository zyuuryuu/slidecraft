/**
 * techreport-redesign-841.test.ts — 技術報告「スタンダード水色」（既定のテンプレート）を手作りの .pptx から
 * 生成テンプレ（TECHREPORT_PRESET）に作り直した（#841）ときの約束。
 *
 *  (a) 旧手作り版の 13 レイアウトの役割は、すべて新しい名前の受け皿がある（LEGACY_NAMES）。
 *  (b) 旧名で固定した原稿（`<!-- slide: 02_本文（1カラム） -->` 等）は黙って落ちず、unknown-layout-pin の警告で
 *      案内して自動選択に戻る。
 *  (c) サンプル原稿 7 本＋deck-0* 5 本＋visuals.md で、warn 以上の診断が旧版より増えない（#841 の不変条件）。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { parseMd } from "../src/engine/md-parser";
import { loadTemplate } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { distillDeckReport } from "../src/engine/distill";
import { TECHREPORT_PRESET } from "../src/engine/template-presets";
import { createSession, newProject, getDeck, getDiagnostics } from "../src/mcp/session";

const ROOT = resolve(__dirname, "..");
const SHIPPED = resolve(ROOT, "public/templates/slide/技術報告_スタンダード水色_TemplateOnly.pptx");
const LEGACY = resolve(ROOT, "tests/fixtures/templates/技術報告_スタンダード水色_旧手作り_TemplateOnly.pptx");

/** 旧名 → 新名（PR 本文の対応表と同じ）。コード／ログは専用の枠を持たず 1 段の本文に入る（コードブロックは本文の中で等幅で描く）。 */
const LEGACY_NAMES: Readonly<Record<string, string>> = {
  "00_表紙": "Title.1Title.Single",
  "01_章扉": "Section.1Title.ColorField",
  "02_本文（1カラム）": "Content.1Body.Single",
  "03_本文（2カラム）": "Column.2Body.Equal",
  "04_図＋説明": "Media.1Body+1Image",
  "05_比較表": "Table.1Table.Single+1Source",
  "06_まとめ": "Closing.1Steps.Single+1Notes",
  "07_コード／ログ": "Content.1Body.Single",
  "08_目次": "Summary.1Agenda.Single",
  "09_KPIハイライト": "KPI.3Value.Equal",
  "10_カード3列": "Summary.3Block.Equal",
  "11_プロセス": "Process.4Step.Sequential",
  "12_課題と対策": "Compare.2Option.Versus",
};

async function layoutNames(path: string): Promise<string[]> {
  const zip = await JSZip.loadAsync(readFileSync(path));
  const files = Object.keys(zip.files).filter((n) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(n));
  return Promise.all(files.map(async (n) => /<p:cSld name="([^"]*)"/.exec(await zip.file(n)!.async("string"))![1]));
}

/** warn 以上の診断（`元のスライド番号:id`）。自動分割で増えたスライドは元のスライドとして数える（#977 で本文の枠に入る
 *  行数が変わり、分割の枚数が旧版と違うため。番号のままだと後ろが全部ずれて比べられない）。 */
async function warns(path: string, md: string): Promise<string[]> {
  const s = createSession();
  const bytes = new Uint8Array(readFileSync(path));
  await newProject(s, bytes, md);
  const { deck, offsets } = distillDeckReport(parseMd(md), buildCatalog(await loadTemplate(bytes)));
  expect(getDeck(s).slides).toHaveLength(deck.slides.length); // 開くときの自動分割と同じ対応表
  const source = deck.slides.map((_, i) => offsets.filter((o) => o <= i).length - 1);
  return getDiagnostics(s).issues.filter((i) => i.level !== "info" && i.id !== "touten-used").map((i) => `${source[i.slideIndex]}:${i.id}`);
}

describe("#841 (a) 旧手作り版の役割はすべて受け皿がある", () => {
  it("LEGACY_NAMES の左辺は旧版のレイアウトを過不足なく覆う", async () => {
    expect((await layoutNames(LEGACY)).sort()).toEqual(Object.keys(LEGACY_NAMES).sort());
  });
  it("右辺はすべて新版にある", async () => {
    const shipped = await layoutNames(SHIPPED);
    for (const [old, now] of Object.entries(LEGACY_NAMES)) {
      expect(TECHREPORT_PRESET.layouts, old).toContain(now);
      expect(shipped, old).toContain(now);
    }
  });
});

describe("#841 (b) 旧名の固定は警告つきで自動選択に戻る（黙って落とさない）", () => {
  it("<!-- slide: 02_本文（1カラム） --> は unknown-layout-pin", async () => {
    expect(await warns(SHIPPED, "<!-- slide: 02_本文（1カラム） -->\n# 見出し\n\n- 本文")).toContain("0:unknown-layout-pin");
  });
});

describe("#841 (c) 代表デッキで warn 以上の診断が旧版より増えない", () => {
  const decks = [
    ...readdirSync(resolve(ROOT, "samples")).filter((f) => /^(manuscript|deck)-0\d.*\.md$/.test(f)).map((f) => resolve(ROOT, "samples", f)),
    resolve(ROOT, "tests/fixtures/slideir-baseline/visuals.md"),
  ].sort();
  it("対象は 13 本", () => expect(decks).toHaveLength(13));
  for (const deck of decks) {
    it(deck.split("/").pop()!, async () => {
      const md = readFileSync(deck, "utf8");
      const before = await warns(LEGACY, md);
      const after = await warns(SHIPPED, md);
      expect(after.filter((w) => !before.includes(w))).toEqual([]);
    });
  }
});
