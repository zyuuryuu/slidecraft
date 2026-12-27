/**
 * sanitize-master.ts — 実テンプレ → 「構造双子（structural twin）」を生成する（master-intake.md §3.1）。
 *
 * 原理: パーサ／スコアラーが消費するのは type・idx・幾何・フォントサイズ・継承・staticText の位置と
 * いった STRUCTURE であり、テキスト内容・画像・ブランド色は（ほぼ）読まない。バグは構造に宿り、
 * 構造は秘密ではない。よって「構造を1bitも変えず、機密（本文テキスト・ロゴ画像・ブランド色・
 * 会社/製品名）だけを落とす」双子を作れば、機密ゼロで parser を回帰検証できる。
 *
 * 保存（＝ロール分類の信号）: <p:ph type/idx> ・ <a:off>/<a:ext> ・ <a:defRPr sz/b> ・ シェイプ構造 ・
 *   name の分類キーワード（catalog の NAME_KEYWORDS〔CLOSING_RE 含む〕/PH_NAME_ROLE・ドット family）・staticText の有無と位置。
 * 落とす（＝機密）: <a:t> 本文テキスト ・ ppt/media/* 画像 ・ srgbClr ブランド色（輝度保存でグレー化）・
 *   name の非キーワード部分（社名/製品名）・図の代替テキスト ・ 外部リンク先 ・ docProps（作者・会社名・題名の一覧）・
 *   テンプレの骨格でない部品ぜんぶ（スライド・ノート・コメント・埋め込み・サムネイルなど。#143: 公開資料には中身が付いている）。
 *
 * 忠実性は tests/sanitize-master.test.ts が機械証明する（実物と twin で buildCatalog のロール／
 * detectPathologies の flag が一致）。一致すれば twin は「parser 検証用途で実物と等価」＝コミット可能。
 *
 * Usage: npx tsx scripts/sanitize-master.ts <in.pptx> <out.pptx>
 */
import { readFileSync, writeFileSync } from "node:fs";
import JSZip from "jszip";
import { BUILTIN_ROLE_DESCR_PREFIX, layoutRole, NAME_KEYWORDS, PH_NAME_ROLE, TITLED_NAME_RE } from "../src/engine/template-catalog";

// name 由来のロール信号。catalog の分類表（レイアウト名 NAME_KEYWORDS〔CLOSING_RE を含む〕・
// プレースホルダ名 PH_NAME_ROLE）をそのまま参照する — 手書きの複製は catalog への語の追加
// （#593 の statement/quote 等）に追随できず双子が非忠実になった（#817, R8）。
// 一致は tests/sanitize-master.test.ts の「catalog の名前分類と一致」が CI で検証する。
const KEYWORD_RES: RegExp[] = [...[...NAME_KEYWORDS, ...PH_NAME_ROLE].map(([re]) => re), TITLED_NAME_RE];

/** name をロール分類キーワード＋ドット family＋数字/区切りだけ残して仮名化。 */
export function sanitizeName(name: string): string {
  if (!name) return name;
  const keep = new Array(name.length).fill(false);
  for (const re of KEYWORD_RES) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    let m: RegExpExecArray | null;
    while ((m = g.exec(name))) {
      for (let i = m.index; i < m.index + m[0].length; i++) keep[i] = true;
      if (m.index === g.lastIndex) g.lastIndex++;
    }
  }
  // XML の実体参照（&#xA; = 名前の中の改行 など）は 1 文字ぶん。崩すと別の名前になる
  for (const m of name.matchAll(/&#?\w+;/g)) keep.fill(true, m.index, m.index + m[0].length);
  // ドット family（"Column.3Body" 等）が既知ロールに対応するなら family 部分を保存
  const dot = name.indexOf(".");
  if (dot > 0 && layoutRole(name) !== "other") for (let i = 0; i < dot; i++) keep[i] = true;
  let out = "";
  for (let i = 0; i < name.length; i++) {
    const c = name[i];
    if (keep[i] || /[.\d\s_()\-/[\]]/.test(c)) out += c;
    else if (/[A-Za-z]/.test(c)) out += "x";
    else if (/[぀-ヿ㐀-鿿＀-￯]/.test(c)) out += "字"; // CJK/かな/全角
    else out += "";
  }
  return out.trim() || "L";
}

/** srgbClr のブランド色を輝度保存グレーへ（ロール判定に無関係・contrast の明暗だけ残す）。 */
function flattenColor(hex: string): string {
  const r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16);
  const y = Math.round(0.3 * r + 0.59 * g + 0.11 * b);
  const h = y.toString(16).padStart(2, "0");
  return (h + h + h).toUpperCase();
}

function sanitizeXml(xml: string): string {
  return xml
    // 本文テキスト（最大の機密）
    .replace(/<a:t>[^<]*<\/a:t>/g, "<a:t>字</a:t>")
    // 図の代替テキスト（社名やロゴの説明が入る）。SlideCraft が書いたロールの目印だけは分類の信号なので残す
    .replace(/ (descr|title)="([^"]*)"/g, (m, k: string, v: string) => (v.startsWith(BUILTIN_ROLE_DESCR_PREFIX) ? m : ` ${k}=""`))
    // 骨格でない部品への参照（部品ごと落とす）
    .replace(/<p:custDataLst>[\s\S]*?<\/p:custDataLst>/g, "")
    // name 属性（cSld レイアウト名・cNvPr シェイプ名・theme/scheme 名）
    .replace(/name="([^"]*)"/g, (_m, v: string) => `name="${sanitizeName(v)}"`)
    // ブランド色 → 輝度保存グレー
    .replace(/<a:srgbClr val="([0-9A-Fa-f]{6})"/g, (_m, v: string) => `<a:srgbClr val="${flattenColor(v)}"`);
}

/** プレゼン本体から、落とした部品（スライド・ノート・セクション名など）への参照を抜く。 */
function sanitizePresentation(xml: string): string {
  return ["sldIdLst", "notesMasterIdLst", "handoutMasterIdLst", "embeddedFontLst", "custShowLst", "custDataLst", "modifyVerifier", "extLst"].reduce(
    (s, tag) => s.replace(new RegExp(`<p:${tag}(?:\\s[^>]*)?(?:/>|>[\\s\\S]*?</p:${tag}>)`, "g"), ""),
    xml,
  );
}

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const DOC_PROPS: Record<string, string> = {
  "docProps/app.xml": `${XML}<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"/>`,
  "docProps/core.xml": `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>twin</dc:title><dc:creator>twin</dc:creator></cp:coreProperties>`,
};

/** テンプレの骨格になる部品。これ以外は写さない。 */
const SKELETON = /^(docProps\/(app|core)\.xml|ppt\/(presentation|presProps|viewProps|tableStyles)\.xml|ppt\/(slideMasters|slideLayouts|theme|media)\/[^/]+)$/;

/** 関係ファイル（.rels）を読み、骨格の部品だけを根元からたどる。たどれたものと、整えた .rels を返す。 */
async function walkSkeleton(zip: JSZip): Promise<{ parts: Set<string>; rels: Map<string, string> }> {
  const parts = new Set<string>();
  const rels = new Map<string, string>();
  const queue = [""]; // "" = パッケージの根元
  for (let part = queue.shift(); part !== undefined; part = queue.shift()) {
    const cut = part.lastIndexOf("/") + 1;
    const path = `${part.slice(0, cut)}_rels/${part.slice(cut)}.rels`;
    const xml = await zip.file(path)?.async("string");
    if (!xml) continue;
    rels.set(path, xml.replace(/<Relationship\b[^>]*?(?:\/>|>\s*<\/Relationship>)/g, (rel) => {
      if (/TargetMode="External"/.test(rel)) return rel.replace(/Target="[^"]*"/, 'Target="https://example.com/"');
      const target = decodeURI(new URL(/Target="([^"]*)"/.exec(rel)?.[1] ?? "", `file:///${part}`).pathname).slice(1);
      if (!SKELETON.test(target) || !zip.file(target)) return "";
      if (!parts.has(target)) {
        parts.add(target);
        queue.push(target);
      }
      return rel;
    }));
  }
  return { parts, rels };
}

// 1×1 透明 PNG（ロゴ画像の差し替え。role/binding は画像バイトを読まない）
const PLACEHOLDER_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

/** 実テンプレ bytes → 構造双子 bytes。構造を保存し機密のみ落とす。 */
export async function sanitizeMasterBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(bytes);
  const out = new JSZip();
  const { parts, rels } = await walkSkeleton(zip);
  const types = await zip.file("[Content_Types].xml")!.async("string");
  out.file("[Content_Types].xml", types.replace(/<Override\b[^>]*PartName="\/([^"]*)"[^>]*\/>/g, (o, part: string) => (parts.has(part) ? o : "")));
  for (const [path, xml] of rels) out.file(path, xml);
  for (const path of parts) {
    const file = zip.file(path)!;
    if (/^ppt\/media\//.test(path)) {
      out.file(path, PLACEHOLDER_PNG); // ロゴ/画像を差し替え（拡張子は保持＝content-type 整合）
    } else if (DOC_PROPS[path]) {
      out.file(path, DOC_PROPS[path]);
    } else if (path === "ppt/presentation.xml") {
      out.file(path, sanitizePresentation(await file.async("string")));
    } else if (/ppt\/(slideLayouts|slideMasters|theme)\/[^/]+\.xml$/.test(path)) {
      out.file(path, sanitizeXml(await file.async("string")));
    } else {
      out.file(path, await file.async("uint8array")); // presProps・viewProps・tableStyles は素通し
    }
  }
  return out.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

async function main() {
  const [inPath, outPath] = process.argv.slice(2);
  if (!inPath || !outPath) {
    console.error("Usage: npx tsx scripts/sanitize-master.ts <in.pptx> <out.pptx>");
    process.exit(1);
  }
  const twin = await sanitizeMasterBytes(readFileSync(inPath));
  writeFileSync(outPath, twin);
  console.log(`wrote twin ${outPath} (${twin.length} bytes)`);
}

// スクリプトとして直接実行された時のみ main（テストから import した時は走らせない）
if (process.argv[1] && /sanitize-master\.ts$/.test(process.argv[1])) void main();
