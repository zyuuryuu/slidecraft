/**
 * browser-pipe.ts — run the machine's own Chrome/Edge confined (browser-confine) and drive it over its debugging PIPE:
 * two inherited file descriptors, so there is no TCP port another process could reach. Shared by the PDF / PNG export
 * (pdf-print, one browser per call) and the AI's pictures (shot-browser, one browser kept for a while) (R8).
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import type { Socket } from "node:net";
import type { Readable, Writable } from "node:stream";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { confinedBrowserArgs } from "./browser-confine";
import { GuardError, type GuardCode } from "./guard-errors";

/** Loads every @font-face and decodes every image (a picture or a print would otherwise race them). A failed one is not
 *  fatal: the CSS fallback font draws, exactly as in the HTML export. */
const SETTLE = `Promise.allSettled([...[...document.fonts].map((f) => f.load()), ...[...document.images].map((i) => i.decode())]).then(() => document.fonts.ready).then(() => true)`;

type CdpReply = { id?: number; result?: Record<string, unknown>; error?: { message?: string } };
export type Send = (method: string, params?: Record<string, unknown>, sessionId?: string) => Promise<Record<string, unknown>>;
export type Page = (method: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>;

/** Minimal DevTools-protocol client over the pipe: NUL-terminated JSON messages, replies matched by id. */
function cdpOverPipe(input: Writable, output: Readable): Send {
  const pending = new Map<number, { resolve: (r: Record<string, unknown>) => void; reject: (e: Error) => void }>();
  let nextId = 0;
  let chunks: Buffer[] = [];
  output.on("data", (chunk: Buffer) => {
    let from = 0;
    for (let nul = chunk.indexOf(0); nul !== -1; nul = chunk.indexOf(0, from)) {
      const msg = JSON.parse(Buffer.concat([...chunks, chunk.subarray(from, nul)]).toString("utf8")) as CdpReply;
      chunks = [];
      from = nul + 1;
      const waiter = msg.id === undefined ? undefined : pending.get(msg.id);
      if (!waiter) continue; // an event, not a reply
      pending.delete(msg.id!);
      if (msg.error) waiter.reject(new Error(msg.error.message ?? "DevTools error"));
      else waiter.resolve(msg.result ?? {});
    }
    chunks.push(chunk.subarray(from));
  });
  // A browser that dies mid-work breaks the pipe; the exit handler reports it, so the stream errors stay quiet.
  input.on("error", () => {});
  output.on("error", () => {});
  return (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      input.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });
}

/** What is being made, for the messages, and the code of "the browser ran but gave nothing". */
export type Output = { what: string; failed: GuardCode };

export interface PipedBrowser {
  send: Send;
  /** The browser is gone (it quit, crashed or never started). */
  gone: () => boolean;
  /** `work`, or the modeled GuardError of whatever goes wrong first: a DevTools error, the browser ending, the deadline. */
  guard: <T>(work: Promise<T>, output: Output, timeoutMs: number) => Promise<T>;
  /** Quit cleanly (so nothing still writes to the profile when it is deleted), or kill. Resolves once it is all gone. */
  close: (how: "quit" | "kill") => Promise<void>;
  /** For process.on("exit"): kill and clean up without waiting. */
  killNow: () => void;
  /** Do not keep Node alive for this browser (it ends by itself when the pipe closes). */
  unref: () => void;
}

/** On Linux and macOS the browser leads a process group of its own, so that all of it can be ended at once. (On Windows
 *  `detached` means a console window instead.) It still quits by itself when this process dies: the pipe closes. */
const OWN_GROUP = process.platform !== "win32";

/** Start the user's browser, confined, with a throwaway profile named `<prefix>…` in the temp directory. `extraArgs` must
 *  not touch the confinement. */
export function startPipedBrowser(browserPath: string, env: NodeJS.ProcessEnv, prefix: string, extraArgs: string[] = []): PipedBrowser {
  const profile = mkdtempSync(join(tmpdir(), prefix));
  const args = [...confinedBrowserArgs(profile, env), ...extraArgs, "--remote-debugging-pipe", "about:blank"];
  const child = spawn(browserPath, args, { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"], windowsHide: true, detached: OWN_GROUP });
  const pipes = [child.stderr, child.stdio[3], child.stdio[4]] as Socket[];
  let stderr = "";
  child.stderr?.on("data", (d: Buffer) => (stderr = (stderr + d.toString()).slice(-4000)));
  /** End the browser AND its helper processes. Killing only the main process leaves the network helper running for a
   *  moment, and it writes its state into the profile while that is being deleted (#1158). */
  const killAll = () => {
    if (!OWN_GROUP || child.pid === undefined) return void child.kill("SIGKILL");
    try {
      process.kill(-child.pid, "SIGKILL"); // the whole group
    } catch {
      // nothing of it is left
    }
  };
  let ending: { launchError?: Error; exitCode?: number | null } | undefined;
  const ended = new Promise<void>((resolve) => {
    child.once("error", (launchError) => {
      ending ??= { launchError };
      resolve();
    });
    child.once("exit", (exitCode) => {
      ending ??= { exitCode };
      if (OWN_GROUP) killAll(); // helpers that outlived it; only now, while the group id cannot belong to anyone else yet
      resolve();
    });
  });
  const removeProfile = () => {
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // a helper process of a killed browser still holds the throwaway profile: the OS temp cleaner takes it
    }
  };
  const send = cdpOverPipe(child.stdio[3] as Writable, child.stdio[4] as Readable);
  let closed: Promise<void> | undefined;
  return {
    send,
    gone: () => ending !== undefined,
    guard: async (work, { what, failed }, timeoutMs) => {
      let timer: NodeJS.Timeout | undefined;
      try {
        return await Promise.race([
          work.catch((e: Error) => {
            throw e instanceof GuardError ? e : new GuardError(`${what}を作れませんでした（${browserPath}）: ${e.message}`, failed);
          }),
          ended.then(() => {
            if (ending?.launchError) throw new GuardError(`ブラウザを起動できませんでした: ${browserPath}（${ending.launchError.message}）`, "browser-launch-failed");
            const tail = stderr.split("\n").filter(Boolean).slice(-3).join(" / ");
            throw new GuardError(`${what}を作る前にブラウザが終了しました（${browserPath}・exit ${ending?.exitCode ?? "-"}）。${tail ? `ブラウザ出力: ${tail}` : ""}`, failed);
          }),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new GuardError(`${what}の作成がタイムアウトしました（${timeoutMs}ms）: ${browserPath}`, "raster-timeout")), timeoutMs);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    },
    close: (how) =>
      (closed ??= (async () => {
        if (how === "quit") send("Browser.close").catch(() => {});
        const kill = setTimeout(killAll, how === "quit" ? 5000 : 0);
        await ended; // the profile is in use until then (Windows refuses to delete open files)
        clearTimeout(kill);
        removeProfile();
      })()),
    killNow: () => {
      if (!ending) killAll();
      removeProfile();
    },
    unref: () => {
      child.unref();
      for (const p of pipes) p?.unref?.();
    },
  };
}

export interface BlankPage {
  page: Page;
  /** Put `html` into the page's about:blank (so it has no file:// origin and cannot pull in a local file, whatever it
   *  says) and wait for its fonts and images. */
  setHtml: (html: string) => Promise<void>;
}

/** Attach to an about:blank target; its documents cannot run scripts. */
export async function attachPage(send: Send, targetId: string): Promise<BlankPage> {
  const { sessionId } = (await send("Target.attachToTarget", { targetId, flatten: true })) as { sessionId: string };
  const page: Page = (method, params) => send(method, params, sessionId);
  await page("Emulation.setScriptExecutionDisabled", { value: true });
  const { frameTree } = (await page("Page.getFrameTree")) as { frameTree: { frame: { id: string } } };
  return {
    page,
    // Sent together: the browser handles a page's commands in order, so waiting in between only costs round trips.
    setHtml: async (html) => {
      await Promise.all([
        page("Page.setDocumentContent", { frameId: frameTree.frame.id, html }),
        page("Runtime.evaluate", { expression: SETTLE, awaitPromise: true }),
      ]);
    },
  };
}
