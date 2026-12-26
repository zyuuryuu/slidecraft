/**
 * mcp-deck-image-only-changed.test.ts — get_deck_image `onlyChanged` (visual-delta.ts): the re-check after
 * an edit returns only the slides whose DRAWING the session has not yet returned as an image.
 *
 * Invariants locked here:
 *  - exact, content-addressed: "changed" ⟺ the slide's rendered markup (the same string the full sheet
 *    and get_slide_image draw, R8) was never returned as an image — an edit re-sends exactly that slide,
 *    a moved slide is not re-sent, an inserted slide is;
 *  - nothing changed → text only, NO browser needed (0 image tokens, no Chrome launch);
 *  - cells keep the full sheet's cell size (2 changed slides cost 2 thumbnails, not a full-width sheet);
 *  - more than maxSlides changed → never silent: remaining/truncated, and the next call returns the rest;
 *  - full get_deck_image and get_slide_image both count as "shown".
 */
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/client";
import { createSession, newProject, type Session } from "../src/mcp/session";
import { buildServer } from "../src/mcp/server";
import { applySlideEdit } from "../src/mcp/slide-edit";
import { insertSlide, moveSlide } from "../src/mcp/structure";
import { findBrowser, renderDeckHtml, planDeckSheet, DECK_SHEET } from "../src/mcp/slide-raster";
import { renderChangedDeckHtml, markSeen, seenRenders, SEEN_CAP } from "../src/mcp/visual-delta";

const TEMPLATE = resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx");
const MD3 = "# 四半期経営レビュー\n> 経営企画部\n\n---\n\n# 現状分析\n\n- 売上高は前年比120%で推移\n- 新規顧客が32社増加\n\n---\n\n# 来期の重点施策\n\n- 既存顧客の深耕\n- 新チャネル開拓";
const TEST_BROWSER = findBrowser()?.path;
const AS_ROOT = typeof process.getuid === "function" && process.getuid() === 0;
const IS_CI = process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true";
const REAL_BROWSER = !!TEST_BROWSER && (!IS_CI || process.env.SLIDECRAFT_E2E_BROWSER === "1");

const savedEnv: Record<string, string | undefined> = {};
function setEnv(k: string, v: string | undefined): void {
  if (!(k in savedEnv)) savedEnv[k] = process.env[k];
  if (v === undefined) delete process.env[k];
  else process.env[k] = v;
}
afterEach(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  for (const k of Object.keys(savedEnv)) delete savedEnv[k];
});

let templateBytes: Uint8Array;
beforeAll(() => {
  templateBytes = new Uint8Array(readFileSync(TEMPLATE));
});
async function loadedSession(md = MD3): Promise<Session> {
  const s = createSession(null);
  await newProject(s, templateBytes, md);
  return s;
}
/** Pretend the AI was shown the full deck sheet (what a successful get_deck_image records). */
function seeAll(s: Session): void {
  markSeen(s, renderDeckHtml(s, {}).bodies);
}
async function connect(s: Session): Promise<Client> {
  const server = buildServer(s);
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  await server.connect(serverT);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientT);
  return client;
}

describe("renderChangedDeckHtml (pure plan)", () => {
  it("a fresh session has seen nothing: every slide is changed, at the full sheet's cell size", async () => {
    const s = await loadedSession();
    const { html, meta } = renderChangedDeckHtml(s, {});
    const full = planDeckSheet(3, {});
    expect(html).not.toBeNull();
    expect(meta.changed).toEqual([0, 1, 2]);
    expect(meta.unchanged).toBe(0);
    expect(meta.remaining).toBe(0);
    expect(meta.truncated).toBe(false);
    expect(meta.cellW).toBe(full.cellW);
    expect(meta.width).toBe(full.width);
  });

  it("after the full sheet was shown, nothing changed → html null, all unchanged", async () => {
    const s = await loadedSession();
    seeAll(s);
    const { html, meta, bodies } = renderChangedDeckHtml(s, {});
    expect(html).toBeNull();
    expect(bodies).toEqual([]);
    expect(meta).toMatchObject({ total: 3, changed: [], unchanged: 3, remaining: 0, count: 0, width: 0, height: 0 });
  });

  it("an edit re-sends exactly the edited slide, in ONE cell of the full sheet's size (not a widened sheet)", async () => {
    const s = await loadedSession();
    seeAll(s);
    const fullCellW = planDeckSheet(3, {}).cellW;
    applySlideEdit(s, 1, "# 現状分析\n\n- 売上高は前年比125%で推移\n- 新規顧客が32社増加");
    const { html, meta } = renderChangedDeckHtml(s, {});
    expect(meta.changed).toEqual([1]);
    expect(meta.unchanged).toBe(2);
    expect(meta.columns).toBe(1);
    expect(meta.cellW).toBe(fullCellW);
    expect(meta.width).toBe(2 * DECK_SHEET.pad + fullCellW);
    expect(html).toContain('data-i="1"');
    expect(html).not.toContain('data-i="0"');
  });

  it("is content-addressed: a moved slide is not re-sent, an inserted slide is", async () => {
    const s = await loadedSession();
    seeAll(s);
    moveSlide(s, 2, 1);
    expect(renderChangedDeckHtml(s, {}).meta.changed).toEqual([]);
    insertSlide(s, 2, "# 追加の論点\n\n- 体制の見直し", "after");
    expect(renderChangedDeckHtml(s, {}).meta.changed).toEqual([3]);
  });

  it("more than maxSlides changed → truncated with remaining; marking those shown yields the rest next", async () => {
    const s = await loadedSession();
    const first = renderChangedDeckHtml(s, { maxSlides: 2 });
    expect(first.meta).toMatchObject({ changed: [0, 1], remaining: 1, truncated: true });
    markSeen(s, first.bodies);
    const second = renderChangedDeckHtml(s, { maxSlides: 2 });
    expect(second.meta).toMatchObject({ changed: [2], remaining: 0, truncated: false });
  });

  it("more changed slides than one sheet can show → the rest is remaining, and the next call returns it (#851)", async () => {
    const s = createSession(null);
    await newProject(s, templateBytes, Array.from({ length: 30 }, (_, i) => `# 見出し ${i}\n\n- 項目 ${i}`).join("\n\n---\n\n"));
    const shown: number[] = [];
    for (let calls = 0; calls < 5; calls++) {
      const { meta, bodies } = renderChangedDeckHtml(s, { columns: 1 });
      expect(meta.changed).toHaveLength(meta.count);
      expect(meta.truncated).toBe(meta.remaining > 0);
      shown.push(...meta.changed);
      markSeen(s, bodies);
      if (!meta.truncated) break;
    }
    expect(shown).toEqual(Array.from({ length: 30 }, (_, i) => i));
  });

  it("rejects maxSlides / columns below 1 (same never-silent invalid-argument as the full sheet)", async () => {
    const s = await loadedSession();
    expect(() => renderChangedDeckHtml(s, { maxSlides: 0 })).toThrow(/maxSlides/);
    expect(() => renderChangedDeckHtml(s, { columns: 0 })).toThrow(/columns/);
  });

  it("the remembered set is bounded: hitting SEEN_CAP resets it (re-sends, never hides)", async () => {
    const s = await loadedSession();
    markSeen(s, Array.from({ length: SEEN_CAP }, (_, i) => `x${i}`));
    seeAll(s);
    expect(seenRenders(s).size).toBe(3);
    expect(renderChangedDeckHtml(s, {}).meta.changed).toEqual([]);
  });
});

describe("get_deck_image onlyChanged (MCP)", () => {
  it("nothing changed → text only, without any browser (0 image tokens, no launch)", async () => {
    setEnv("SLIDECRAFT_BROWSER", "/nonexistent/browser");
    setEnv("PATH", "/nonexistent");
    const s = await loadedSession();
    seeAll(s);
    const client = await connect(s);
    const res = (await client.callTool({ name: "get_deck_image", arguments: { onlyChanged: true } })) as { content: Array<{ type: string; text?: string }>; isError?: boolean };
    expect(res.isError).toBeFalsy();
    expect(res.content.map((c) => c.type)).toEqual(["text"]);
    expect(JSON.parse(res.content[0].text!)).toMatchObject({ onlyChanged: true, total: 3, changed: [], unchanged: 3, remaining: 0 });
  });

  it("onlyChanged with start is rejected with the modeled invalid-argument envelope (never silent)", async () => {
    const s = await loadedSession();
    const client = await connect(s);
    const res = (await client.callTool({ name: "get_deck_image", arguments: { onlyChanged: true, start: 1 } })) as { content: Array<{ text?: string }> };
    const env = JSON.parse(res.content[0].text!);
    expect(env).toMatchObject({ ok: false, code: "invalid-argument" });
    expect(env.error).toMatch(/onlyChanged/);
  });

  it.skipIf(!REAL_BROWSER)("real browser: full sheet and get_slide_image count as shown; an edit re-sends one cell", async () => {
    setEnv("SLIDECRAFT_BROWSER", TEST_BROWSER);
    if (AS_ROOT) setEnv("SLIDECRAFT_BROWSER_NO_SANDBOX", "1");
    const s = await loadedSession();
    const client = await connect(s);
    type R = { content: Array<{ type: string; text?: string; data?: string }>; isError?: boolean };
    const slide = (await client.callTool({ name: "get_slide_image", arguments: { index: 2 } })) as R;
    expect(slide.isError).toBeFalsy();
    const firstPass = (await client.callTool({ name: "get_deck_image", arguments: { onlyChanged: true } })) as R;
    expect(JSON.parse(firstPass.content[1].text!).changed).toEqual([0, 1]);
    applySlideEdit(s, 0, "# 四半期経営レビュー（改訂）\n> 経営企画部");
    const after = (await client.callTool({ name: "get_deck_image", arguments: { onlyChanged: true } })) as R;
    expect(after.content.map((c) => c.type)).toEqual(["image", "text"]);
    const meta = JSON.parse(after.content[1].text!);
    expect(meta).toMatchObject({ changed: [0], unchanged: 2 });
    const png = Buffer.from(after.content[0].data!, "base64");
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([meta.width, meta.height]);
  }, 60000);
});
