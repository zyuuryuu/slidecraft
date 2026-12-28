/** output-folder.test.ts — ADR-0051 stage 3: an AI's export is a new file in the user's SlideCraft folder. */
import { describe, it, expect, afterEach } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { buildServer } from "../src/mcp/server";
import { createSession } from "../src/mcp/session";
import { createSoloHostContext, DocRegistry, MemTemplateStore, type HostContext } from "../src/mcp/host-core";
import { writeNewScopedFile } from "../src/mcp/fs-scope";
import { documentsDir, outputFolder, xdgDocuments } from "../src/mcp/output-folder";
import { safeName } from "../src/shared/file-name";
import { builtinDeck } from "./helpers/builtin-deck";

const dirs: string[] = [];
const tmp = (): string => { const d = realpathSync(mkdtempSync(join(tmpdir(), "sc-out-"))); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

type Call = (name: string, args?: Record<string, unknown>) => Promise<Record<string, unknown>>;
async function connect(host: HostContext, session = createSession(null)): Promise<Call> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await buildServer(session, { host, registerResources: false }).connect(b);
  const c = new Client({ name: "t", version: "1" });
  await c.connect(a);
  return async (name, args = {}) => JSON.parse(((await c.callTool({ name, arguments: args })) as { content: { text: string }[] }).content[0].text) as Record<string, unknown>;
}
const solo = (docs: string): Promise<Call> => { const s = createSession(null); return connect({ ...createSoloHostContext(s), outputDir: outputFolder(() => docs) }, s); };

describe("exports of an AI without --root", () => {
  it("writes the file into <documents>/SlideCraft, named after the title, and answers with its path only", async () => {
    const docs = tmp();
    const call = await solo(docs);
    await call("use_template", builtinDeck("四半期の報告"));
    expect(existsSync(join(docs, "SlideCraft"))).toBe(false); // made by the first export, not by starting
    const r = await call("export_pptx");
    expect(r.file).toBe(join(docs, "SlideCraft", "四半期の報告.pptx"));
    expect(fileURLToPath(r.path as string)).toBe(r.file);
    expect(r).not.toHaveProperty("dataBase64");
    expect(readFileSync(r.file as string).subarray(0, 2).toString()).toBe("PK");
  });

  it("never writes over a file: the second export gets a number", async () => {
    const docs = tmp();
    const call = await solo(docs);
    await call("use_template", builtinDeck("報告"));
    const first = (await call("export_pptx")).file as string;
    const before = readFileSync(first);
    expect((await call("export_pptx")).file).toBe(join(docs, "SlideCraft", "報告 (2).pptx"));
    expect((await call("export_pptx", { filename: "報告.pptx" })).file).toBe(join(docs, "SlideCraft", "報告 (3).pptx"));
    expect(readFileSync(first).equals(before)).toBe(true);
  });

  it("save_project marks the deck saved only when the file was written", async () => {
    const docs = tmp();
    const call = await solo(docs);
    await call("use_template", builtinDeck("報告"));
    expect(await call("save_project", { filename: "../外.scft" })).toMatchObject({ ok: false, code: "scope-violation" });
    expect(await call("get_project_info")).toMatchObject({ dirty: true });
    expect((await call("save_project")).file).toBe(join(docs, "SlideCraft", "報告.scft"));
    expect(await call("get_project_info")).toMatchObject({ dirty: false });
    expect(readdirSync(docs)).toEqual(["SlideCraft"]);
  });

  it("an AI of the collab host writes there too; the GUI's connection still gets the bytes and writes nothing", async () => {
    const docs = tmp();
    const registry = new DocRegistry();
    const ctx = (ai: boolean): HostContext => ({ registry, active: () => undefined, setActive: () => {}, sharedOnly: ai, guiClient: !ai, templates: new MemTemplateStore(), outputDir: outputFolder(() => docs) });
    const gui = await connect(ctx(false));
    const { templateId } = await gui("create_template", {});
    const { docId } = await gui("use_template", { id: templateId, markdown: "# 共同の資料" });
    expect(await gui("save_project", { docId })).toHaveProperty("dataBase64");
    expect(readdirSync(docs)).toEqual([]);
    const ai = await connect(ctx(true));
    expect((await ai("export_pptx", { docId })).file).toBe(join(docs, "SlideCraft", "共同の資料.pptx"));
  });

  it("a folder that cannot be used is said, and tried again on the next call", async () => {
    const docs = tmp();
    writeFileSync(join(docs, "SlideCraft"), "a file in the way");
    const call = await solo(docs);
    await call("use_template", builtinDeck("報告"));
    expect(await call("export_pptx")).toMatchObject({ ok: false, code: "no-output-folder", error: expect.stringContaining("SlideCraft") });
    rmSync(join(docs, "SlideCraft"));
    expect(await call("export_pptx")).toHaveProperty("file");
  });
});

describe("a folder that stops taking files", () => {
  // Vitest may run as root, which no permission bit stops: a folder that is not there makes the same open() fail.
  it("a refused write is said the same way, not thrown as a crash, and the deck stays unsaved", async () => {
    const docs = tmp();
    const s = createSession(null);
    const gone = join(docs, "gone");
    const call = await connect({ ...createSoloHostContext(s), outputDir: () => gone }, s);
    await call("use_template", builtinDeck("報告"));
    for (const name of ["export_pptx", "save_project"]) {
      expect(await call(name), name).toMatchObject({ ok: false, code: "no-output-folder", error: expect.stringContaining("--root") });
    }
    expect(await call("get_project_info")).toMatchObject({ dirty: true });
  });

  it("the user deletes the folder while the server runs: the next export makes it again", async () => {
    const docs = tmp();
    const call = await solo(docs);
    await call("use_template", builtinDeck("報告"));
    await call("export_pptx");
    rmSync(join(docs, "SlideCraft"), { recursive: true });
    expect((await call("export_pptx")).file).toBe(join(docs, "SlideCraft", "報告.pptx"));
  });
});

describe("the file name", () => {
  it("is the title as the app's own save dialog writes it: spaces stay, what Windows refuses goes", async () => {
    const docs = tmp();
    const call = await solo(docs);
    await call("use_template", builtinDeck("AI が作った資料: 1/2"));
    expect((await call("export_pptx")).file).toBe(join(docs, "SlideCraft", "AI が作った資料 1 2.pptx"));
    expect(safeName(" ?*\u0000 ")).toBe("");
  });
});

describe("writeNewScopedFile", () => {
  it("does not write through a link, and refuses a path or another extension", () => {
    const root = tmp();
    const outside = join(tmp(), "other.pptx");
    writeFileSync(outside, "keep");
    try { symlinkSync(outside, join(root, "a.pptx")); } catch { return; } // Windows without the right to make links
    expect(writeNewScopedFile(root, "a.pptx", "pptx", new Uint8Array([1]))).toBe(join(root, "a (2).pptx"));
    expect(readFileSync(outside, "utf8")).toBe("keep");
    for (const bad of ["../a.pptx", "x/a.pptx", "a.exe"]) expect(() => writeNewScopedFile(root, bad, "pptx", new Uint8Array())).toThrow();
  });
});

describe("the documents folder", () => {
  it("reads the translated name Linux keeps, and falls back to Documents", () => {
    expect(xdgDocuments('# c\nXDG_DESKTOP_DIR="$HOME/デスクトップ"\nXDG_DOCUMENTS_DIR="$HOME/ドキュメント"\n', "/home/u")).toBe("/home/u/ドキュメント");
    expect(xdgDocuments('XDG_DOCUMENTS_DIR="/data/docs"', "/home/u")).toBe("/data/docs");
    expect(xdgDocuments("", "/home/u")).toBeUndefined();
    expect(documentsDir("darwin", "/Users/u")).toBe(join("/Users/u", "Documents"));
    const home = tmp();
    mkdirSync(join(home, ".config"));
    expect(documentsDir("linux", home)).toBe(join(home, "Documents"));
  });
});
