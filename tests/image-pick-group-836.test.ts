/**
 * image-pick-group-836.test.ts — #836 の選択側の根本原因。
 *
 * 画像 1 枚＋箇条書きの「グループでない」スライドが、旧手作りマガジンでは 10_画像３連（画像つきカード 3 枚の
 * グループ用レイアウト＝groupKind: card）に選ばれ、本文が 1 枚目のカードの小さな枠に押し込まれて欠けていた
 * （body-box-overflow）。原因は pickLayout の画像優先（写真枠あり −100）が、本文枠数の差（|5−1|×10＝+40）より
 * 強く効いていたこと。グループ用レイアウトの枠はグループごとのセルなので、グループでないスライドには使わない
 * （#593 の twoBodyContent と同じ扱い）。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createSession, newProject, getDeck, entriesAndBudget, getDiagnostics } from "../src/mcp/session";
import { autoSelectLayout } from "../src/engine/template-loader";

const ROOT = resolve(__dirname, "..");
const LEGACY = resolve(ROOT, "tests/fixtures/templates/ビジュアルデッキ_マガジン_旧手作り_TemplateOnly.pptx");

async function open(md: string) {
  const s = createSession();
  await newProject(s, new Uint8Array(readFileSync(LEGACY)), md);
  return s;
}

describe("#836 グループでない画像スライドはグループ用レイアウトに入らない（旧手作りマガジン）", () => {
  const cases: [string, number][] = [
    ["manuscript-05-sales-pitch.md", 4],
    ["manuscript-05-sales-pitch.md", 10],
    ["manuscript-07-campaign.md", 4],
  ];
  for (const [file, index] of cases) {
    it(`${file}#${index}`, async () => {
      const s = await open(readFileSync(resolve(ROOT, "samples", file), "utf8"));
      const d = getDeck(s);
      const catalog = entriesAndBudget(s).entries;
      const name = autoSelectLayout(d.slides[index], index, d.slides.length, catalog);
      expect(catalog.find((e) => e.name === name)?.groupKind).toBeUndefined();
      expect(name).toBe("13_本文（1カラム）");
      const overflow = getDiagnostics(s).issues.filter((i) => i.id === "body-box-overflow" && i.slideIndex === index);
      expect(overflow).toEqual([]);
    });
  }
});
