/**
 * fetch-wild-corpus.ts — 公開配布されている実物のテンプレートを手元に集める（#143）。
 *
 * 台帳は scripts/wild-corpus.json（URL・SHA-256・出典・ライセンス・census で確かめた病理）。実物は
 * tests/fixtures/wild/（gitignore 済み）に置き、**コミットしない**（再配布の条件を 1 件ずつ確かめずに済ませるため）。
 * ハッシュが台帳と違えば配布元が変わったということなので、置かずに失敗する。
 *
 * 台帳に載せるのは、URL が開けて `pathology-census.ts` で病理が見つかった個体だけ。病理をテストで固定したいときは
 * `sanitize-master.ts` で構造双子（文字・画像・色を抜いた骨格）にして tests/fixtures/templates/ へコミットし、
 * 台帳の `twin` に書く。CI で回るのは双子だけ（tests/wild-corpus-143.test.ts）。
 *
 * Usage: npx tsx scripts/fetch-wild-corpus.ts && npx tsx scripts/pathology-census.ts
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { downloadWithRetry } from "./download-retry.mjs";

export interface WildEntry {
  /** 置くときの名前（tests/fixtures/wild/ の中）。 */
  file: string;
  url: string;
  sha256: string;
  source: string;
  license: string;
  what: string;
  pathology: string;
  /** コミットした構造双子（tests/fixtures/templates/ の中）。 */
  twin?: string;
}

const HERE = dirname(fileURLToPath(import.meta.url));
export const WILD_DIR = join(HERE, "../tests/fixtures/wild");

export const readLedger = (): WildEntry[] => JSON.parse(readFileSync(join(HERE, "wild-corpus.json"), "utf8"));

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** 1 件を `dir` に置く。もう同じものがあれば取りに行かない。 */
export async function placeEntry(
  e: WildEntry,
  dir: string,
  download: (url: string, opts: { verify: (b: Uint8Array) => void }) => Promise<Uint8Array> = downloadWithRetry,
): Promise<"kept" | "fetched"> {
  const path = join(dir, e.file);
  if (existsSync(path) && sha256(readFileSync(path)) === e.sha256) return "kept";
  const bytes = await download(e.url, {
    verify: (b) => {
      const got = sha256(b);
      if (got !== e.sha256)
        throw new Error(`${e.file}: SHA-256 が台帳と違います（配布元が変わった可能性）\n  台帳: ${e.sha256}\n  実際: ${got}\n  url: ${e.url}`);
    },
  });
  mkdirSync(dir, { recursive: true });
  writeFileSync(path, bytes);
  return "fetched";
}

async function main() {
  let failed = 0;
  for (const e of readLedger()) {
    try {
      const how = await placeEntry(e, WILD_DIR);
      console.log(`${how === "kept" ? "そのまま" : "取得"}  ${e.file}  ${e.license}  ${e.what}`);
    } catch (err) {
      failed++;
      console.error(`失敗  ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (failed) process.exit(1); // 残りも試してから、まとめて失敗にする
}

if (process.argv[1] && /fetch-wild-corpus\.ts$/.test(process.argv[1])) void main();
