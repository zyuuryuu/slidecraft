/**
 * アプリが異常終了しても、協働ホスト（host.cjs）だけが残らない。Windows は親が死んでも子を終わらせない。
 * アプリはホストの標準入力の片側を持ち続けるだけで、その端が閉じたらホストが自分で終わる（collab.rs の sidecar_env）。
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildSync } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const dir = mkdtempSync(join(tmpdir(), "slidecraft-host-exit-"));
const children: ChildProcess[] = [];
beforeAll(() => {
  buildSync({ entryPoints: [resolve(__dirname, "../src/mcp/host-main.ts")], bundle: true, jsx: "automatic", platform: "node", format: "cjs", target: "node20", outfile: join(dir, "host.cjs"), external: ["elkjs", "./grid-*.mjs", "./render-*.mjs"], logLevel: "error" });
}, 60_000);
afterAll(() => { children.forEach((c) => c.kill("SIGKILL")); rmSync(dir, { recursive: true, force: true }); });

async function start(env: Record<string, string>): Promise<ChildProcess> {
  const c = spawn(process.execPath, [join(dir, "host.cjs")], { env: { ...process.env, SLIDECRAFT_PORT: "0", SLIDECRAFT_HOST_JSON: join(dir, `${children.length}.json`), ...env }, stdio: ["pipe", "pipe", "ignore"] });
  children.push(c);
  await new Promise((r) => c.stdout!.once("data", r)); // READY
  return c;
}
const exit = (c: ChildProcess, ms: number) => Promise.race([new Promise((r) => c.once("exit", (code) => r(code))), new Promise((r) => setTimeout(() => r("still running"), ms))]);

describe("協働ホストはアプリと一緒に終わる", () => {
  it("アプリ側の端が開いている間は動き、閉じたら終わる", async () => {
    const c = await start({ SLIDECRAFT_EXIT_WITH_STDIN: "1" });
    expect(await exit(c, 400)).toBe("still running");
    const gone = exit(c, 10_000);
    c.stdin!.end();
    expect(await gone).toBe(0);
  }, 20_000);
  it("印の無い起動（手で動かすとき）は、標準入力が閉じても動き続ける", async () => {
    const c = await start({});
    c.stdin!.end();
    expect(await exit(c, 800)).toBe("still running");
  }, 20_000);
});
