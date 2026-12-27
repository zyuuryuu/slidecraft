/**
 * wild-corpus-143.test.ts — 公開配布されている実物のテンプレートで確かめる仕組み（#143）。
 *
 * 実物（tests/fixtures/wild/）は gitignore で、CI には無い。CI で回るのは台帳の検査・取得の規則・コミットした
 * 構造双子だけ。実物と双子の一致は、手元に実物があるときだけ確かめる（scripts/fetch-wild-corpus.ts で取る）。
 */
import { describe, it, expect } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "fs";
import { createHash } from "crypto";
import { tmpdir } from "os";
import { join, resolve } from "path";
import JSZip from "jszip";
import { placeEntry, readLedger, WILD_DIR, type WildEntry } from "../scripts/fetch-wild-corpus";
import { sanitizeMasterBytes, sanitizeName } from "../scripts/sanitize-master";
import { autoSelectLayout, loadTemplate } from "../src/engine/template-loader";
import { assessTemplateHealth, buildCatalog } from "../src/engine/template-catalog";
import { detectPathologies } from "../src/engine/master-pathology";
import { parseMd } from "../src/engine/md-parser";

const fx = (n: string) => resolve(__dirname, "fixtures/templates", n);
const ledger = readLedger();

/** パーサが見る構造（ロール・枠・病理）。 */
async function structure(bytes: Uint8Array) {
  const tpl = await loadTemplate(bytes);
  return {
    layouts: buildCatalog(tpl).map((l) => ({ role: l.role, bodies: l.bodyCount, phs: l.placeholders.map((p) => `${p.role}@${p.idx}`) })),
    ...(({ counts, slideSize }) => ({ counts, slideSize }))(detectPathologies(tpl, "x")),
  };
}

describe("台帳", () => {
  it("どの行も、取りに行く先・ハッシュ・出典・ライセンス・病理がそろっている", () => {
    expect(ledger.length).toBeGreaterThan(0);
    for (const e of ledger) {
      expect(e.url, e.file).toMatch(/^https:\/\//);
      expect(e.sha256, e.file).toMatch(/^[0-9a-f]{64}$/);
      expect(e.file).toMatch(/^[\w-]+\.(pptx|potx)$/);
      for (const k of ["source", "license", "what", "pathology"] as const) expect(e[k], `${e.file}.${k}`).not.toBe("");
      if (e.twin) expect(existsSync(fx(e.twin)), e.twin).toBe(true);
    }
    expect(new Set(ledger.map((e) => e.file)).size).toBe(ledger.length);
  });
});

describe("取得", () => {
  const body = new TextEncoder().encode("template");
  const entry = (sha256: string): WildEntry => ({ file: "a.pptx", url: "https://example.com/a.pptx", sha256, source: "s", license: "l", what: "w", pathology: "p" });
  const good = entry(createHash("sha256").update(body).digest("hex"));
  const inDir = async (run: (dir: string) => Promise<void>) => {
    const dir = mkdtempSync(join(tmpdir(), "wild-"));
    try { await run(dir); } finally { rmSync(dir, { recursive: true }); }
  };

  it("ハッシュが合えば置き、2 回目は取りに行かない", () => inDir(async (dir) => {
    let calls = 0;
    const download = async (_url: string, o: { verify: (b: Uint8Array) => void }) => { calls++; o.verify(body); return body; };
    expect(await placeEntry(good, dir, download)).toBe("fetched");
    expect(await placeEntry(good, dir, download)).toBe("kept");
    expect(calls).toBe(1);
  }));

  it("ハッシュが違えば失敗し、何も置かない", () => inDir(async (dir) => {
    const download = async (_url: string, o: { verify: (b: Uint8Array) => void }) => { o.verify(body); return body; };
    await expect(placeEntry(entry("0".repeat(64)), dir, download)).rejects.toThrow("SHA-256 が台帳と違います");
    expect(existsSync(join(dir, "a.pptx"))).toBe(false);
  }));
});

describe("構造双子に中身が残らない（公開資料はスライドやノートが付いたまま配られる）", () => {
  /** スライド付きの見本に、公開資料でよく付いてくる部品を足したもの。 */
  async function deckWithBaggage(): Promise<Uint8Array> {
    const zip = await JSZip.loadAsync(readFileSync(fx("報告書テンプレート_官公庁_全レイアウト見本.pptx")));
    const edit = async (p: string, f: (s: string) => string) => zip.file(p, f(await zip.file(p)!.async("string")));
    zip.file("customXml/item1.xml", "<x>SECRET</x>");
    zip.file("docProps/thumbnail.jpeg", "SECRET");
    zip.file("ppt/tags/tag1.xml", '<p:tagLst xmlns:p="x"><p:tag name="SECRET" val="SECRET"/></p:tagLst>');
    await edit("docProps/app.xml", (s) => s.replace("</Properties>", "<Company>SECRET</Company></Properties>"));
    await edit("_rels/.rels", (s) => s.replace("</Relationships>", '<Relationship Id="rT" Type="x/thumbnail" Target="docProps/thumbnail.jpeg"/></Relationships>'));
    await edit("ppt/slideLayouts/_rels/slideLayout1.xml.rels", (s) =>
      s.replace("</Relationships>", '<Relationship Id="rX" Type="x/tags" Target="../tags/tag1.xml"/><Relationship Id="rY" Type="x/hyperlink" Target="https://SECRET.example/" TargetMode="External"/></Relationships>'));
    await edit("ppt/slideLayouts/slideLayout1.xml", (s) => s.replace(/<p:cNvPr /, '<p:cNvPr descr="SECRET" '));
    return zip.generateAsync({ type: "uint8array" });
  }

  it("骨格でない部品・代替テキスト・会社名・リンク先を落とし、残った参照はすべて行き先がある", async () => {
    const source = await deckWithBaggage();
    const twin = await sanitizeMasterBytes(source);
    const zip = await JSZip.loadAsync(twin);
    const names = Object.keys(zip.files).filter((n) => !zip.files[n].dir);
    expect(names.filter((n) => /slides\/|notes|customXml|tags|thumbnail/.test(n))).toEqual([]);
    for (const n of names) if (!n.startsWith("ppt/media/")) expect(await zip.file(n)!.async("string"), n).not.toContain("SECRET");

    for (const n of names.filter((x) => x.endsWith(".rels"))) {
      const base = n.replace(/_rels\/([^/]*)\.rels$/, "$1");
      for (const m of (await zip.file(n)!.async("string")).matchAll(/<Relationship\b[^>]*>/g)) {
        if (m[0].includes('TargetMode="External"')) continue;
        const target = new URL(/Target="([^"]*)"/.exec(m[0])![1], `file:///${base}`).pathname.slice(1);
        expect(names, `${n} → ${target}`).toContain(target);
      }
    }
    for (const m of (await zip.file("[Content_Types].xml")!.async("string")).matchAll(/PartName="\/([^"]*)"/g)) expect(names).toContain(m[1]);
    expect(await zip.file("ppt/presentation.xml")!.async("string")).not.toMatch(/sldIdLst|notesMasterIdLst/);
    expect(await structure(twin)).toEqual(await structure(source));
  });

  it("名前の中の改行（実体参照）は崩さない", () => {
    expect(sanitizeName("タイトルと&#xA;縦書き")).toMatch(/^タイトルと&#xA;/);
  });
});

describe("文化庁の教材スライドの双子（出典は scripts/wild-corpus.json）", () => {
  const twin = "Twin_Bunka93897601_TemplateOnly.pptx";

  it("実物と同じ病理を持ち、テンプレートとして使える", async () => {
    const tpl = await loadTemplate(readFileSync(fx(twin)));
    expect(tpl.layouts).toHaveLength(14);
    expect(detectPathologies(tpl, twin).counts).toEqual({ "figure-as-body": 4 });
    expect(assessTemplateHealth(buildCatalog(tpl)).status).not.toBe("rejected");
  });

  it("箇条書きは、2 段でなく本文 1 つのレイアウトに入る（#1046）", async () => {
    const catalog = buildCatalog(await loadTemplate(readFileSync(fx(twin))));
    const deck = parseMd("# 表紙\n\n---\n\n# 本文\n\n- 一つ目\n- 二つ目\n\n---\n\n# まとめ\n\n- 次の一歩");
    const bodies = deck.slides.map((s, i) => catalog.find((l) => l.name === autoSelectLayout(s, i, deck.slides.length, catalog))!.bodyCount);
    expect(bodies).toEqual([0, 1, 1]);
  });

  for (const e of ledger.filter((x) => x.twin)) {
    it.skipIf(!existsSync(join(WILD_DIR, e.file)))(`手元の実物と一致する: ${e.file}`, async () => {
      expect(await structure(readFileSync(fx(e.twin!)))).toEqual(await structure(readFileSync(join(WILD_DIR, e.file))));
    });
  }
});
