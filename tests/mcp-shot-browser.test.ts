/**
 * mcp-shot-browser.test.ts — #852: the AI's pictures share one confined browser for a while instead of starting one each.
 *  - failures are modeled, and one bad picture never spoils the next (a new browser is started);
 *  - the browser really is reused, quits when unused, and leaves neither a process nor a profile behind;
 *  - each picture is on its own: own context, own size, no scripts, no local files (ADR-0043).
 * Real-browser cases stay out of the required CI job (#281), as in mcp-slide-image.test.ts.
 */
import { afterEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildSync } from "esbuild";
import { decodePng } from "../src/mcp/png-decode";
import { closeShotBrowser, shootHtml } from "../src/mcp/shot-browser";
import { findBrowser } from "../src/mcp/slide-raster";

const IS_CI = process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true";
const BROWSER = findBrowser()?.path;
const REAL_BROWSER = !!BROWSER && (!IS_CI || process.env.SLIDECRAFT_E2E_BROWSER === "1");
const env = { ...process.env, ...(process.getuid?.() === 0 ? { SLIDECRAFT_BROWSER_NO_SANDBOX: "1" } : {}) };
const SIZE = { width: 80, height: 40, timeoutMs: 30_000, env };

const profiles = (pid = process.pid) => readdirSync(tmpdir()).filter((n) => n.startsWith(`slidecraft-shot-${pid}-`));
const flat = (color: string) => `<style>*{margin:0}</style><div style="width:100vw;height:100vh;background:${color}"></div>`;
function pixel(png: Buffer, x = 5, y = 5): number[] {
  const { w, data } = decodePng(png)!;
  return [...data.subarray((y * w + x) * 4, (y * w + x) * 4 + 3)];
}

const temps: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), "shot-test-"));
  temps.push(d);
  return d;
}
/** The module as a file that a separate Node process can load. */
function bundledShotBrowser(): string {
  const outfile = join(tempDir(), "shot.cjs");
  buildSync({ entryPoints: [resolve(__dirname, "../src/mcp/shot-browser.ts")], bundle: true, platform: "node", format: "cjs", outfile });
  return outfile;
}
afterEach(async () => {
  await closeShotBrowser();
  temps.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true }));
});

describe("failures are modeled and leave nothing behind", () => {
  it.skipIf(process.platform === "win32")("a browser that does not start, quits at once, or hangs", async () => {
    await expect(shootHtml("/nonexistent/browser", "x", SIZE)).rejects.toMatchObject({ code: "browser-launch-failed" });
    await expect(shootHtml("/bin/false", "x", SIZE)).rejects.toMatchObject({ code: "raster-failed" });
    const hang = join(tempDir(), "hang.sh");
    writeFileSync(hang, "#!/bin/sh\nexec sleep 60\n");
    chmodSync(hang, 0o755);
    await expect(shootHtml(hang, "x", { ...SIZE, timeoutMs: 300 })).rejects.toMatchObject({ code: "raster-timeout" });
    expect(profiles()).toEqual([]);
  });

  it.skipIf(process.platform === "win32")("a helper process still writing to the profile ends with the browser, so the profile stays deleted (#1158)", { timeout: 30_000 }, async () => {
    // Stands in for Chrome's network helper, which outlives a killed browser and saves its state (up to 5 s here).
    const browser = join(tempDir(), "with-helper.sh");
    writeFileSync(
      browser,
      `#!/bin/sh
for a in "$@"; do case "$a" in --user-data-dir=*) d="\${a#*=}";; esac; done
(i=0; while [ $i -lt 500 ]; do mkdir -p "$d/Default"; echo x > "$d/Default/state$i"; i=$((i+1)); sleep 0.01; done) &
exec sleep 60
`,
    );
    chmodSync(browser, 0o755);
    const settled = () => new Promise((done) => setTimeout(done, 200)); // a surviving helper would have written again

    await expect(shootHtml(browser, "x", { ...SIZE, timeoutMs: 300 })).rejects.toMatchObject({ code: "raster-timeout" });
    await settled();
    expect(profiles(), "after a failed picture").toEqual([]);

    const script = `require(${JSON.stringify(bundledShotBrowser())}).shootHtml(${JSON.stringify(browser)}, "x", { width: 80, height: 40, timeoutMs: 30000, env: process.env }).catch(() => {}); setTimeout(() => process.exit(0), 300)`;
    const run = spawnSync(process.execPath, ["-e", script], { env, timeout: 20_000, encoding: "utf8" });
    expect(run.status, run.stderr).toBe(0);
    await settled();
    expect(profiles(run.pid), "after the server process ended").toEqual([]);
  });

  it("a profile left by a process that no longer exists is removed at the next start; a live one's is kept", async () => {
    const dead = spawnSync(process.execPath, ["-e", ""]).pid;
    const orphan = join(tmpdir(), `slidecraft-shot-${dead}-test`);
    const live = join(tmpdir(), `slidecraft-shot-${process.ppid}-test`);
    mkdirSync(orphan);
    mkdirSync(live);
    temps.push(orphan, live);
    await shootHtml("/nonexistent/browser", "x", SIZE).catch(() => {});
    expect(existsSync(orphan)).toBe(false);
    expect(existsSync(live)).toBe(true);
  });
});

describe.skipIf(!REAL_BROWSER)("the kept browser (real Chrome/Edge)", () => {
  it("serves picture after picture, each with its own content and size, also at the same time", { timeout: 60_000 }, async () => {
    expect(pixel(await shootHtml(BROWSER!, flat("#ff0000"), SIZE))).toEqual([255, 0, 0]);
    const [profile] = profiles();
    const [a, b, c] = await Promise.all([
      shootHtml(BROWSER!, flat("#00ff00"), SIZE),
      shootHtml(BROWSER!, flat("#0000ff"), { ...SIZE, width: 120, height: 60 }),
      shootHtml(BROWSER!, "", SIZE),
    ]);
    expect(pixel(a)).toEqual([0, 255, 0]);
    expect(pixel(b)).toEqual([0, 0, 255]);
    expect(decodePng(b)).toMatchObject({ w: 120, h: 60 });
    expect(pixel(c)).toEqual([255, 255, 255]); // nothing of the pictures before it
    expect(profiles()).toEqual([profile]); // still the first browser
  });

  it("quits when unused, and the next picture starts another", { timeout: 60_000 }, async () => {
    await shootHtml(BROWSER!, flat("#ff0000"), { ...SIZE, idleMs: 100 });
    const before = profiles();
    expect(before).toHaveLength(1);
    await expect.poll(() => profiles(), { timeout: 10_000 }).toEqual([]);
    expect(pixel(await shootHtml(BROWSER!, flat("#00ff00"), SIZE))).toEqual([0, 255, 0]);
    expect(profiles()).not.toEqual(before);
  });

  it("a picture that times out does not spoil the next one", { timeout: 60_000 }, async () => {
    await shootHtml(BROWSER!, flat("#ff0000"), SIZE);
    await expect(shootHtml(BROWSER!, flat("#ff0000"), { ...SIZE, timeoutMs: 1 })).rejects.toMatchObject({ code: "raster-timeout" });
    expect(profiles()).toEqual([]);
    expect(pixel(await shootHtml(BROWSER!, flat("#00ff00"), SIZE))).toEqual([0, 255, 0]);
  });

  it("the page runs no script and cannot show a local file", { timeout: 60_000 }, async () => {
    const svg = join(tempDir(), "secret.svg");
    writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="#ff0000"/></svg>');
    const html = `<style>*{margin:0}</style><img src="${pathToFileURL(svg).href}"><script>document.body.style.background="#00ff00"</script>`;
    expect(pixel(await shootHtml(BROWSER!, html, SIZE), 60, 35)).toEqual([255, 255, 255]);
  });

  it("does not keep the server process alive, and is gone after it", { timeout: 60_000 }, () => {
    const script = `require(${JSON.stringify(bundledShotBrowser())}).shootHtml(${JSON.stringify(BROWSER)}, "x", { width: 80, height: 40, timeoutMs: 30000, env: process.env }).then((p) => console.log(p.length))`;
    const run = spawnSync(process.execPath, ["-e", script], { env, timeout: 20_000, encoding: "utf8" });
    expect(run.status, run.stderr).toBe(0); // the idle time is 2 minutes: ending now proves nothing waits for it
    expect(Number(run.stdout)).toBeGreaterThan(50);
    expect(profiles(run.pid)).toEqual([]);
  });
});
