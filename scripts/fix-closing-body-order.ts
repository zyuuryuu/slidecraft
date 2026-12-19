/**
 * fix-closing-body-order.ts — one-off (#820): 出荷テンプレ 3 種（と全レイアウト見本 fixture）の締めレイアウト
 * 「06_まとめ」で、本文の枠の番号（placeholder の idx）を本文が入る順に並べ替える。
 *
 * 病理: 06_まとめ の本文の枠は idx 1＝1 行分の太字の見出し枠（見本では「検証結果の要点」）、idx 2＝箇条書きの本文枠、
 * idx 3＝高さ 0.01″ の飾り枠、idx 4＝「Next Action」箱の中身。SlideCraft は本文を idx の小さい本文枠から順に入れる
 * （placeholder-binding.ts の役割束縛）ので、「# 次のステップ」＋箇条書き 2 行のような締めスライドの本文が
 * 1 行の見出し枠に入り、2 行目が欠けて描かれていた。
 *
 * 修正: 06_まとめ の `<p:ph idx>` だけを 2→1（箇条書きの本文枠）・4→2（Next Action）・1→4（見出し枠）に付け替える。
 * 汎用の締めレイアウト Closing.1Steps.Single+1Notes（idx 1＝手順・idx 2＝補足）と同じ並びになる。枠の位置・書式・
 * 名前・他のレイアウトは 1 文字も変えない。見本 fixture は 06_まとめ を使うスライドの `<p:ph idx>` も同じ表で
 * 付け替える（見本の見た目は変わらない）。冪等: 既に付け替え済みのパッケージには触れない。
 *
 * Usage: npx tsx scripts/fix-closing-body-order.ts
 */
import JSZip from "jszip";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const PATHS = [
  "tests/fixtures/templates/技術報告_スタンダード水色_旧手作り_TemplateOnly.pptx",
  // マガジンは #839 で生成テンプレに作り直した（06_まとめ は無い）。手作り版は fixture として残すので、そちらに掛ける
  "tests/fixtures/templates/ビジュアルデッキ_マガジン_旧手作り_TemplateOnly.pptx",
  "tests/fixtures/templates/配布資料_公文書高密度_旧手作り_TemplateOnly.pptx",
  "tests/fixtures/templates/技術報告_スタンダード水色_旧手作り_全レイアウト見本.pptx",
  "tests/fixtures/templates/ビジュアルデッキ_マガジン_旧手作り_全レイアウト見本.pptx",
  "tests/fixtures/templates/配布資料_公文書高密度_旧手作り_全レイアウト見本.pptx",
];

export const LAYOUT_NAME = "06_まとめ";

/** 付け替え表（旧 idx → 新 idx）。 */
export const REMAP: Readonly<Record<string, string>> = { 1: "4", 2: "1", 4: "2" };

/** 修正前の 06_まとめ で各 idx を持つ枠の名前（この形のときだけ付け替える）。 */
const BEFORE: Readonly<Record<string, string>> = { 1: "Text Placeholder 2", 2: "Content Placeholder 3", 4: "Content Placeholder 5" };
/** 修正後の形（冪等の判定用）。 */
const AFTER: Readonly<Record<string, string>> = { 4: "Text Placeholder 2", 1: "Content Placeholder 3", 2: "Content Placeholder 5" };

/** `<p:sp>` ごとの { name, idx }（idx の無い枠・placeholder でない図形は idx undefined）。 */
export function placeholderIdxByName(xml: string): { name: string; idx: string | undefined }[] {
  return [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].map((m) => ({
    name: m[0].match(/<p:cNvPr\b[^>]*\bname="([^"]*)"/)?.[1] ?? "",
    idx: m[0].match(/<p:ph\b[^>]*\bidx="(\d+)"/)?.[1],
  }));
}

const matches = (xml: string, shape: Readonly<Record<string, string>>): boolean => {
  const got = placeholderIdxByName(xml);
  return Object.entries(shape).every(([idx, name]) => got.some((p) => p.name === name && p.idx === idx));
};

/** `<p:ph>` タグの idx 属性だけを REMAP で付け替える（他の属性・要素は触らない）。 */
export function remapPhIdx(xml: string): string {
  return xml.replace(/<p:ph\b[^>]*>/g, (tag) =>
    tag.replace(/\bidx="(\d+)"/, (a: string, idx: string) => (REMAP[idx] ? `idx="${REMAP[idx]}"` : a)),
  );
}

/** 1 パッケージを直す。戻り値 = 書き換えた part の一覧（空 = 変更なし）。 */
export async function fixPackage(bytes: Uint8Array): Promise<{ zip: JSZip; changed: string[] }> {
  const zip = await JSZip.loadAsync(bytes);
  const layouts = Object.keys(zip.files).filter((n) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(n));
  let layoutPath: string | undefined;
  let layoutXml = "";
  for (const n of layouts) {
    const xml = await zip.file(n)!.async("string");
    if (xml.includes(`<p:cSld name="${LAYOUT_NAME}"`)) {
      layoutPath = n;
      layoutXml = xml;
    }
  }
  if (!layoutPath) throw new Error(`layout ${LAYOUT_NAME} not found`);
  if (matches(layoutXml, AFTER)) return { zip, changed: [] };
  if (!matches(layoutXml, BEFORE)) throw new Error(`${LAYOUT_NAME}: unexpected placeholder shape`);
  const changed = [layoutPath];
  zip.file(layoutPath, remapPhIdx(layoutXml), { createFolders: false });
  const layoutFile = layoutPath.split("/").pop()!;
  for (const rel of Object.keys(zip.files).filter((n) => /^ppt\/slides\/_rels\/slide\d+\.xml\.rels$/.test(n))) {
    const relXml = await zip.file(rel)!.async("string");
    if (!relXml.includes(`slideLayouts/${layoutFile}"`)) continue;
    const slidePath = rel.replace("_rels/", "").replace(/\.rels$/, "");
    zip.file(slidePath, remapPhIdx(await zip.file(slidePath)!.async("string")), { createFolders: false });
    changed.push(slidePath);
  }
  return { zip, changed };
}

async function main(): Promise<void> {
  for (const p of PATHS) {
    const abs = resolve(p);
    const { zip, changed } = await fixPackage(readFileSync(abs));
    if (changed.length === 0) {
      console.log(`unchanged: ${p}`);
      continue;
    }
    const out = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    writeFileSync(abs, out);
    console.log(`fixed: ${p} (${changed.join(", ")})`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
