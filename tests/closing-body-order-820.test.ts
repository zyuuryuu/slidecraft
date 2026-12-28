/**
 * closing-body-order-820.test.ts — #820: 技術報告テンプレの締めレイアウト「06_まとめ」で、箇条書き 2 行の本文が
 * 1 行分の見出し枠に入り 2 行目が欠けて描かれた。get_slide は issues: []・capacity 2/18 で黙っていた（never-silent 違反）。
 *
 * 原因は 2 つ:
 *  (1) テンプレ: 06_まとめ の本文枠の番号（idx）が「1＝1 行の見出し枠・2＝箇条書きの本文枠・4＝Next Action」の順で、
 *      本文は idx の小さい本文枠から入る（placeholder-binding.ts）。同じ形が マガジン／配布資料 にもある。
 *      → scripts/fix-closing-body-order.ts で idx を 1＝本文枠・2＝Next Action・4＝見出し枠に付け替えた。
 *  (2) 診断: body-overflow はテンプレ全体で 1 つの本文枠（1 カラム本文、18 行）で測り、実際に入る枠を見ていなかった。
 *      → 新ルール body-box-overflow（warn）: 本文が実際に入る枠（export と同じ BindingPlan）に収まらなければ告げる。
 *
 * 受け入れ基準（Issue 本文）: 上の 2 行の原稿で、2 行とも枠内に描かれる（または溢れるなら warn が出る）ことを示すテスト。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { basename, resolve } from "path";
import JSZip from "jszip";
import { loadTemplate, autoSelectLayout, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { REVIEW_RULES } from "../src/engine/review-rules";
import { slideBindingPlan } from "../src/engine/group-binding";
import { paragraphLines } from "../src/engine/distill";
import { parseMd } from "../src/engine/md-parser";
import { PATHS, LAYOUT_NAME, fixPackage, placeholderIdxByName } from "../scripts/fix-closing-body-order";

const ROOT = resolve(__dirname, "..");
const SHIPPED_DIR = resolve(ROOT, "public/templates/slide");
const LEGACY_TECH = resolve(ROOT, "tests/fixtures/templates/技術報告_スタンダード水色_旧手作り_TemplateOnly.pptx");
const AFFECTED = [
  // #841 で同梱の技術報告も生成テンプレに作り直した（06_まとめ は無い）。手作り版は fixture に残る
  resolve(ROOT, "tests/fixtures/templates/技術報告_スタンダード水色_旧手作り_TemplateOnly.pptx"),
  // #839 で同梱のマガジンは生成テンプレに作り直した。手作り版は fixture に残る（絶対パスは resolve がそのまま返す）
  resolve(ROOT, "tests/fixtures/templates/ビジュアルデッキ_マガジン_旧手作り_TemplateOnly.pptx"),
  // #842 で同梱の配布資料も生成テンプレに作り直した。手作り版は fixture に残る
  resolve(ROOT, "tests/fixtures/templates/配布資料_公文書高密度_旧手作り_TemplateOnly.pptx"),
];
/** Issue の再現原稿（UAT 2026-12-19）。 */
const REPRO = "# 次のステップ\n\n- 試用版をインストール\n- お問い合わせ窓口へ連絡";

const load = async (file: string) => loadTemplate(readFileSync(resolve(SHIPPED_DIR, file)));
const boxOverflows = (md: string, tpl: TemplateData) =>
  diagnoseDeck(parseMd(md), buildCatalog(tpl), tpl.layouts).filter((i) => i.id === "body-box-overflow");

/** 修正前（UAT 時点）の 06_まとめ を再現する: 出荷テンプレに付け替えの逆をかける。 */
async function preFix(file: string): Promise<TemplateData> {
  const zip = await JSZip.loadAsync(readFileSync(resolve(SHIPPED_DIR, file)));
  for (const n of Object.keys(zip.files).filter((x) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(x))) {
    const xml = await zip.file(n)!.async("string");
    if (!xml.includes(`<p:cSld name="${LAYOUT_NAME}"`)) continue;
    const inverse: Record<string, string> = { 4: "1", 1: "2", 2: "4" };
    zip.file(n, xml.replace(/<p:ph\b[^>]*>/g, (t) => t.replace(/\bidx="(\d+)"/, (a, i: string) => (inverse[i] ? `idx="${inverse[i]}"` : a))));
  }
  return loadTemplate(await zip.generateAsync({ type: "uint8array" }));
}

describe("#820 受け入れ基準: 締めの箇条書き 2 行が 06_まとめ の本文枠に収まる", () => {
  for (const file of AFFECTED) {
    it(basename(file), async () => {
      const tpl = await load(file);
      const catalog = buildCatalog(tpl);
      const slide = parseMd(REPRO).slides[0];
      const name = autoSelectLayout(slide, 0, 1, catalog);
      expect(name).toBe(LAYOUT_NAME); // 締めとして 06_まとめ に入る（選出は変えない）
      const layout = tpl.layouts.find((l) => l.name === name)!;
      const body = slideBindingPlan(slide, layout).assignments.find((a) => a.content.idx === "1")!;
      const box = catalog.find((e) => e.name === name)!.placeholders.find((p) => p.idx === body.placeholder.idx)!;
      // 箇条書きの本文枠（見本で要点の箇条書きが入る枠）に入り、2 行とも収まる
      expect(layout.placeholders.find((p) => p.idx === body.placeholder.idx)!.name).toBe("Content Placeholder 3");
      const lines = body.content.content.paragraphs.reduce((n, p) => n + paragraphLines(p, box.charsPerLine), 0);
      expect(lines).toBe(2);
      expect(box.maxLines).toBeGreaterThanOrEqual(lines);
      expect(boxOverflows(REPRO, tpl)).toEqual([]);
    });
  }
});

describe("#820 never-silent: 本文が実際に入る枠に収まらなければ warn", () => {
  it("ルール表に warn で登録されている", () => {
    expect(REVIEW_RULES).toContainEqual({ id: "body-box-overflow", level: "warn" });
  });

  for (const file of AFFECTED) {
    it(`修正前の 06_まとめ（${basename(file)}）では、1 行の見出し枠に 4 項目入る原稿で warn が出る`, async () => {
      const before = await preFix(file);
      // UAT の 2 項目は枠の上下に半行ずつ出るだけで、ほかの文字に掛からない（配布資料は枠の余白の内側に入る）。
      const slight = diagnoseDeck(parseMd(REPRO), buildCatalog(before), before.layouts).filter((i) => /^body|^text/.test(i.id ?? ""));
      expect(slight.every((i) => i.id === "text-tight" && i.level === "info")).toBe(true);
      const found = diagnoseDeck(parseMd(`${REPRO}\n- 社内の説明会を開く\n- 次回の日程を決める`), buildCatalog(before), before.layouts).filter((i) => i.id === "body-overflow"); // このページのただ 1 つの本文
      expect(found.map((i) => [i.slideIndex, i.level])).toEqual([[0, "warn"]]);
      expect(found[0].message).toContain(LAYOUT_NAME);
      expect(found[0].message).toContain("Text Placeholder 2");
      expect(found[0].message).toMatch(/推定 [56] 行 > 枠 [12] 行/) /* 4 行＋段落の間隔（#954） */;
      expect(found[0].levers).toEqual(["split", "condense", "visualize"]);
    });
  }

  it("修正後も、Next Action 枠（2 つ目の本文）に入りきらない量なら warn が出る", async () => {
    const tpl = await load(LEGACY_TECH);
    const md = `<!-- slide: ${LAYOUT_NAME} -->\n# まとめ\n\n<!-- col -->\n- 要点\n\n<!-- col -->\n${Array.from({ length: 6 }, (_, k) => `- 次の行動 ${k + 1}`).join("\n")}`;
    const found = await boxOverflows(md, tpl);
    expect(found).toHaveLength(1);
    expect(found[0].message).toContain("Content Placeholder 5");
  });

  it("テンプレ全体の枠で body-overflow が出たスライドには重ねて出さない", async () => {
    const tpl = await preFix(LEGACY_TECH);
    const md = `# 次のステップ\n\n${Array.from({ length: 60 }, (_, k) => `- 行動 ${k + 1}`).join("\n")}`;
    const ids = diagnoseDeck(parseMd(md), buildCatalog(tpl), tpl.layouts).map((i) => i.id);
    expect(ids).toContain("body-overflow");
    expect(ids).not.toContain("body-box-overflow");
  });

  it("テンプレ無し・layouts 無し（GUI の 2 引数呼び出し）では出さない", async () => {
    const tpl = await preFix(LEGACY_TECH);
    expect(diagnoseDeck(parseMd(REPRO)).some((i) => i.id === "body-box-overflow")).toBe(false);
    expect(diagnoseDeck(parseMd(REPRO), buildCatalog(tpl)).some((i) => i.id === "body-box-overflow")).toBe(false);
  });
});

describe("#820 誤検知の歯止め: 同梱サンプル × 出荷テンプレで出る body-box-overflow は既知の 1 件だけ", () => {
  // グループ（カード・工程・KPI・比較）のスライドは対象外（小さな番号枠・値枠の行数見積りが粗く、KPI の値は
  // kpi-value-overflow が幅で測る）。この表に載っているのは実際に欠けて描かれる既知の不具合（別 Issue）で、
  // それが直ればここから消す（#836）。
  const KNOWN: Record<string, string[]> = {
    // マガジンの 10_画像３連（#836）は #839 の作り直しで同梱版から無くなった（生成版の画像 3 枚は本文が入る枠を持つ）
  };
  const samples = readdirSync(resolve(ROOT, "samples")).filter((f) => f.endsWith(".md") && f !== "README.md").sort();
  for (const file of readdirSync(SHIPPED_DIR).filter((f) => f.endsWith(".pptx")).sort()) {
    it(file, async () => {
      const tpl = await load(file);
      const got: string[] = [];
      for (const m of samples) {
        for (const i of boxOverflows(readFileSync(resolve(ROOT, "samples", m), "utf8"), tpl)) {
          got.push(`${m}#${i.slideIndex} ${i.message.match(/レイアウト（(.+?)）/)![1]}`);
        }
      }
      expect(got).toEqual(KNOWN[file] ?? []);
    });
  }
});

describe("#820 scripts/fix-closing-body-order.ts", () => {
  for (const p of PATHS) {
    it(`適用済みで冪等（${p}）`, async () => {
      const { changed } = await fixPackage(readFileSync(resolve(ROOT, p)));
      expect(changed).toEqual([]);
    });
  }

  it("見本 fixture の締めスライドは付け替え後も同じ枠に同じ文が入る（見出し→見出し枠・要点→本文枠）", async () => {
    const zip = await JSZip.loadAsync(readFileSync(resolve(ROOT, "tests/fixtures/templates/技術報告_スタンダード水色_旧手作り_全レイアウト見本.pptx")));
    const slide = await zip.file("ppt/slides/slide9.xml")!.async("string");
    const layout = await zip.file("ppt/slideLayouts/slideLayout5.xml")!.async("string");
    expect(layout).toContain(`<p:cSld name="${LAYOUT_NAME}"`);
    const nameOf = (idx: string) => placeholderIdxByName(layout).find((p) => p.idx === idx)?.name;
    const textAt = (idx: string) =>
      [...slide.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].map((m) => m[0]).filter((sp) => new RegExp(`<p:ph\\b[^>]*\\bidx="${idx}"`).test(sp))
        .map((sp) => [...sp.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((t) => t[1]).join(""))[0];
    expect([nameOf("4"), textAt("4")]).toEqual(["Text Placeholder 2", "検証結果の要点"]);
    expect([nameOf("1"), textAt("1")]).toEqual(["Content Placeholder 3", "eBPF型の有効性を確認統合は現実的工数"]);
    expect([nameOf("2"), textAt("2")]).toEqual(["Content Placeholder 5", "互換性検証提案書の作成"]);
  });
});
