/**
 * broken-template.test.ts — #1339: 中身の壊れたテンプレートは、受け取る入口（MCP の new_project と画面の取り込み）でエラーにする。
 */
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { assertIntactPptx, DamagedPptxError } from "../src/engine/pptx-intact";
import { applyTemplateBytes, applyTemplateBytesAsFaithfulRemake, applyTemplateBytesAsRemake } from "../src/components/apply-template";
import { createSession, newProject } from "../src/mcp/session";
import { GuardError } from "../src/mcp/guard-errors";
import i18n from "../src/i18n";

const ROOT = resolve(__dirname, "..");
const good = readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx"));

/** One bit flipped in the compressed data of `part`, `off` bytes in — what one wrong base64 character does. */
function damaged(part: string, off: number): Uint8Array {
  const b = Buffer.from(good);
  const name = b.indexOf(part); // the local header: the name follows its two lengths
  b[name + b.readUInt16LE(name - 4) + b.readUInt16LE(name - 2) + off] ^= 1;
  return new Uint8Array(b);
}
async function without(edit: (z: JSZip) => void): Promise<Uint8Array> {
  const z = await JSZip.loadAsync(good);
  edit(z);
  return z.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}
const partOf = (bytes: Uint8Array) => assertIntactPptx(bytes).then(() => "intact", (e: Error) => (e instanceof DamagedPptxError ? e.part ?? "file" : `other: ${e.message}`));

describe("assertIntactPptx", () => {
  it.each([10, 60, 120])("finds one wrong bit in _rels/.rels (+%i bytes)", async (off) => {
    expect(await partOf(damaged("_rels/.rels", off))).toBe("_rels/.rels");
  });

  it("finds it in any other part too", async () => {
    expect(await partOf(damaged("ppt/theme/theme1.xml", 80))).toBe("ppt/theme/theme1.xml");
  });

  it("finds a cut file, and a package that does not lead to its presentation", async () => {
    expect(await partOf(new Uint8Array(good.subarray(0, good.length - 400)))).toBe("file");
    expect(await partOf(await without((z) => z.remove("_rels/.rels")))).toBe("_rels/.rels");
    expect(await partOf(await without((z) => z.remove("[Content_Types].xml")))).toBe("[Content_Types].xml");
    expect(await partOf(await without((z) => z.remove("ppt/presentation.xml")))).toBe("_rels/.rels");
  });

  it("stops checking, without holding the content, when the unpacked size is beyond the budget", async () => {
    const bomb = await without((z) => z.file("ppt/media/big.bin", new Uint8Array(3_000_000)));
    await expect(assertIntactPptx(bomb, 1_000_000)).resolves.toBeUndefined();
  });

  it("accepts every template in the repository", async () => {
    const files = execFileSync("git", ["-c", "core.quotepath=off", "ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter((f) => /\.(pptx|potx)$/.test(f));
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) expect([f, await partOf(readFileSync(resolve(ROOT, f)))]).toEqual([f, "intact"]);
  }, 60_000);
});

describe("the ways in", () => {
  const bytes = damaged("_rels/.rels", 60);

  it("new_project refuses it with a code and the way out", async () => {
    const s = createSession(null);
    const e = await newProject(s, bytes, "# 題").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(GuardError);
    expect(e).toMatchObject({ code: "template-damaged" });
    expect((e as Error).message).toContain("_rels/.rels");
    expect(s.template).toBeNull();
  });

  it.each([["import", applyTemplateBytes], ["faithful re-make", applyTemplateBytesAsFaithfulRemake], ["re-make", applyTemplateBytesAsRemake]] as const)("the app refuses it: %s", async (_n, apply) => {
    await i18n.changeLanguage("ja");
    const seen: unknown[] = [];
    const errors: (string | null)[] = [];
    const r = await apply(bytes, "x.pptx", { setTemplateData: (t) => void seen.push(t), setTemplateName: () => {}, setParseError: (m) => void errors.push(m) });
    expect(r.ok).toBe(false);
    expect(seen).toEqual([]);
    expect(errors).toEqual([i18n.t("applyTemplate.damaged")]);
  });
});
