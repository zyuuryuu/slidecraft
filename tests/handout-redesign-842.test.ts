/**
 * handout-redesign-842.test.ts — 配布資料「公文書高密度」を手作りの .pptx から生成テンプレ（HANDOUT_PRESET）に
 * 作り直した（#842）ときの約束。
 *
 *  (a) 旧手作り版の 13 レイアウトの役割は、すべて新しい名前の受け皿がある（LEGACY_NAMES）。
 *  (b) 旧名で固定した原稿（`<!-- slide: 03_サマリと詳細 -->` 等）は黙って落ちず、unknown-layout-pin の警告で
 *      案内して自動選択に戻る。
 *  (c) サンプル原稿 7 本＋deck-0* 5 本＋visuals.md で、warn 以上の診断が旧版より増えない（#842 の不変条件）。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { HANDOUT_PRESET } from "../src/engine/template-presets";
import { createSession, newProject, getDeck, getDiagnostics } from "../src/mcp/session";

const ROOT = resolve(__dirname, "..");
const SHIPPED = resolve(ROOT, "public/templates/slide/配布資料_公文書高密度_TemplateOnly.pptx");
const LEGACY = resolve(ROOT, "tests/fixtures/templates/配布資料_公文書高密度_旧手作り_TemplateOnly.pptx");

/** 旧名 → 新名（PR 本文の対応表と同じ）。旧 03_サマリと詳細（左が太い非対称の 2 列）は主従の 2 列へ。等幅の 2 列（Column.2Body.Equal）は新設。 */
const LEGACY_NAMES: Readonly<Record<string, string>> = {
  "00_表紙": "Title.1Title.Single",
  "01_章扉": "Section.1Title.ColorField",
  "02_本文（３ブロック）": "Column.3Body.Equal",
  "03_サマリと詳細": "Column.2Body.MainSub",
  "04_図＋説明": "Media.1Body+1Image",
  "05_比較表": "Table.1Table.Single+1Source",
  "06_まとめ": "Closing.1Steps.Single+1Notes",
  "07_コード／ログ": "Content.1Body.Single",
  "08_目次": "Summary.1Agenda.Single",
  "09_KPIハイライト": "KPI.3Value.Equal",
  "10_カード3列": "Summary.3Block.Equal",
  "11_プロセス": "Process.4Step.Sequential",
  "12_論点と対応": "Compare.2Option.Versus",
};

async function layoutNames(path: string): Promise<string[]> {
  const zip = await JSZip.loadAsync(readFileSync(path));
  const files = Object.keys(zip.files).filter((n) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(n));
  return Promise.all(files.map(async (n) => /<p:cSld name="([^"]*)"/.exec(await zip.file(n)!.async("string"))![1]));
}

async function warns(path: string, md: string): Promise<string[]> {
  const s = createSession();
  await newProject(s, new Uint8Array(readFileSync(path)), md);
  return getDiagnostics(s).issues.filter((i) => i.level !== "info" && i.id !== "touten-used").map((i) => `${i.slideIndex}:${i.id}`);
}

async function pages(path: string, md: string): Promise<number> {
  const s = createSession();
  await newProject(s, new Uint8Array(readFileSync(path)), md);
  return getDeck(s).slides.length;
}

describe("#842 (a) 旧手作り版の役割はすべて受け皿がある", () => {
  it("LEGACY_NAMES の左辺は旧版のレイアウトを過不足なく覆う", async () => {
    expect((await layoutNames(LEGACY)).sort()).toEqual(Object.keys(LEGACY_NAMES).sort());
  });
  it("右辺はすべて新版にある", async () => {
    const shipped = await layoutNames(SHIPPED);
    for (const [old, now] of Object.entries(LEGACY_NAMES)) {
      expect(HANDOUT_PRESET.layouts, old).toContain(now);
      expect(shipped, old).toContain(now);
    }
  });
});

describe("#842 等幅の 2 列（旧版の 2 列は左右非対称だった）", () => {
  it("Column.2Body.Equal の 2 つの本文枠は同じ幅・同じ高さ・同じ文字サイズ", async () => {
    const { loadTemplate } = await import("../src/engine/template-loader");
    const tpl = await loadTemplate(readFileSync(SHIPPED));
    const l = tpl.layouts.find((x) => x.name === "Column.2Body.Equal")!;
    const [a, b] = ["Body1.Left", "Body2.Right"].map((n) => l.placeholders.find((p) => p.name === n)!);
    expect([a.w, a.h, a.fontSize]).toEqual([b.w, b.h, b.fontSize]);
  });
});

describe("#842 (b) 旧名の固定は警告つきで自動選択に戻る（黙って落とさない）", () => {
  it("<!-- slide: 03_サマリと詳細 --> は unknown-layout-pin", async () => {
    expect(await warns(SHIPPED, "<!-- slide: 03_サマリと詳細 -->\n# 見出し\n\n- 本文")).toContain("0:unknown-layout-pin");
  });
});

describe("#842 (c) 代表デッキで warn 以上の診断が旧版より増えない", () => {
  const decks = [
    ...readdirSync(resolve(ROOT, "samples")).filter((f) => /^(manuscript|deck)-0\d.*\.md$/.test(f)).map((f) => resolve(ROOT, "samples", f)),
    resolve(ROOT, "tests/fixtures/slideir-baseline/visuals.md"),
  ].sort();
  it("対象は 14 本", () => expect(decks).toHaveLength(14));
  for (const deck of decks) {
    it(deck.split("/").pop()!, async () => {
      const md = readFileSync(deck, "utf8");
      // 本文 14pt（旧版 12pt）で分割が増えるとページ番号がずれるので、種類ごとの件数で比べる。
      // 題名の無いスライドが分かれると、続きにも missing-title が付く。これだけは増えた枚数まで許す。
      const count = (all: string[]) => all.map((w) => w.split(":")[1]).reduce((m, id) => m.set(id, (m.get(id) ?? 0) + 1), new Map<string, number>());
      const before = count(await warns(LEGACY, md));
      const after = count(await warns(SHIPPED, md));
      const more = (await pages(SHIPPED, md)) - (await pages(LEGACY, md));
      expect([...after].filter(([id, n]) => n > (before.get(id) ?? 0) + (id === "missing-title" ? more : 0))).toEqual([]);
    });
  }
});
