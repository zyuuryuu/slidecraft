/**
 * shot-browser.ts — #852: photograph a page for the AI with a browser that stays open for a while. Measured, a picture
 * took ≈ 0.4 s, of which ≈ 0.35 s was starting and quitting the browser; the AI's fix → look loop pays that every time.
 *
 * What keeps the confinement of one browser per picture (ADR-0043):
 *  - same flags (dead network, no extensions, sandbox on) and a throwaway profile, deleted when the browser ends;
 *  - every picture gets its OWN browser context (cookies, cache, storage separate, like a private window), used once and
 *    thrown away, so nothing carries over from one deck's picture to the next;
 *  - scripts are off in the page, and it is an about:blank document without a file:// origin;
 *  - the debugging pipe is reachable by this process only; when this process ends, the pipe closes and the browser quits;
 *  - an unused browser quits after IDLE_MS, so an old, unpatched one does not linger.
 */
import { readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attachPage, startPipedBrowser, type BlankPage, type Output, type PipedBrowser } from "./browser-pipe";

/** Long enough for the AI to edit and look again, short enough not to hold the memory of a forgotten browser. */
const IDLE_MS = 120_000;
const PROFILE_PREFIX = "slidecraft-shot-";
/** A picture is taken at the next frame; without the 60-per-second limit that is right away (≈ 40 ms of each picture). */
const NO_FRAME_WAIT = "--disable-frame-rate-limit";
const SHOT: Output = { what: "スクリーンショット", failed: "raster-failed" };

type OwnPage = BlankPage & { browserContextId: string };
interface Kept {
  key: string;
  browser: PipedBrowser;
  /** The next picture's page, opened after the last picture (≈ 30 ms of each picture). null = taken. */
  next: Promise<OwnPage> | null;
  busy: number;
  idle?: NodeJS.Timeout;
}

let kept: Kept | null = null;

async function openBlankPage({ send }: PipedBrowser): Promise<OwnPage> {
  const { browserContextId } = (await send("Target.createBrowserContext")) as { browserContextId: string };
  const { targetId } = (await send("Target.createTarget", { url: "about:blank", browserContextId })) as { targetId: string };
  return { ...(await attachPage(send, targetId)), browserContextId };
}

function openAhead(browser: PipedBrowser): Promise<OwnPage> {
  const page = openBlankPage(browser);
  page.catch(() => {}); // a failure is reported by the picture that uses the page
  return page;
}

/** Profiles of processes that were killed before they could clean up. */
function removeOrphanProfiles(): void {
  for (const name of readdirSync(tmpdir())) {
    const pid = name.startsWith(PROFILE_PREFIX) ? Number(name.slice(PROFILE_PREFIX.length).split("-")[0]) : 0;
    if (!Number.isInteger(pid) || pid <= 0) continue;
    try {
      process.kill(pid, 0); // signal 0 only asks whether the process exists
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ESRCH") continue;
      try {
        rmSync(join(tmpdir(), name), { recursive: true, force: true });
      } catch {
        // still held by a browser that is just quitting: the next start gets it
      }
    }
  }
}

function start(browserPath: string, env: NodeJS.ProcessEnv, key: string): Kept {
  removeOrphanProfiles();
  const browser = startPipedBrowser(browserPath, env, `${PROFILE_PREFIX}${process.pid}-`, [NO_FRAME_WAIT]);
  browser.unref();
  process.once("exit", browser.killNow);
  return { key, browser, next: openAhead(browser), busy: 0 };
}

async function retire(k: Kept, how: "quit" | "kill"): Promise<void> {
  if (kept === k) kept = null;
  clearTimeout(k.idle);
  await k.browser.close(how);
  process.off("exit", k.browser.killNow);
}

/** Quit the kept browser now (tests; nothing to do when there is none). */
export async function closeShotBrowser(): Promise<void> {
  if (kept) await retire(kept, "quit");
}

export interface ShotOptions {
  timeoutMs: number;
  env: NodeJS.ProcessEnv;
  width: number;
  height: number;
  idleMs?: number;
}

/** PNG of `html` in a width×height window. Any failure is a modeled GuardError. */
export async function shootHtml(browserPath: string, html: string, o: ShotOptions): Promise<Buffer> {
  const key = `${browserPath}\0${o.env["SLIDECRAFT_BROWSER_NO_SANDBOX"] ?? ""}`;
  // Another browser was asked for, or this one died while unused: replace it (a busy one finishes its picture first).
  if (kept && (kept.key !== key || kept.browser.gone())) {
    const old = kept;
    kept = null;
    clearTimeout(old.idle);
    if (old.busy === 0) void retire(old, "quit");
  }
  const k = (kept ??= start(browserPath, o.env, key));
  k.busy++;
  clearTimeout(k.idle);
  let failed = true;
  try {
    const png = await k.browser.guard(shoot(k, html, o), SHOT, o.timeoutMs);
    failed = false;
    return png;
  } finally {
    k.busy--;
    // After any failure the browser's state is unknown: the next picture starts a new one.
    if (failed) await retire(k, "kill");
    else if (k.busy === 0 && kept !== k) void retire(k, "quit");
    else if (k.busy === 0) k.idle = setTimeout(() => void retire(k, "quit"), o.idleMs ?? IDLE_MS).unref();
  }
}

async function shoot(k: Kept, html: string, { width, height }: ShotOptions): Promise<Buffer> {
  const opened = k.next ?? openAhead(k.browser); // null: another picture is being taken right now
  k.next = null;
  const { page, setHtml, browserContextId } = await opened;
  await Promise.all([page("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false }), setHtml(html)]);
  const { data } = await page("Page.captureScreenshot", { format: "png" });
  k.browser.send("Target.disposeBrowserContext", { browserContextId }).catch(() => {}); // nobody waits for the clean-up
  k.next ??= openAhead(k.browser);
  return Buffer.from(data as string, "base64");
}
