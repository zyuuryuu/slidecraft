/**
 * host-main.ts — the runnable entry for the collab listener sidecar (bundled by `build:host` and
 * spawned by the Tauri host in P2.3). Reads the port + handshake path from env, starts the
 * listener, and reaps cleanly on SIGINT/SIGTERM. Errors exit non-zero so the supervisor notices.
 */
import { createCollabHost } from "./host";
import { formatReadyLine } from "./host-handshake";
import { outputFolder } from "./output-folder";
import { hostOptionsFromEnv } from "./host-options";

async function main(): Promise<void> {
  // #727: no bind-address input exists — the host is 127.0.0.1 only (host-options.ts).
  const { port, hostJsonPath, metricsPath } = hostOptionsFromEnv(process.env);
  const host = await createCollabHost({ port, hostJsonPath, metricsPath, outputDir: outputFolder() });
  // Machine-readable handshake on STDOUT for the Tauri supervisor (P2.3) to read {url,token,guiToken}
  // directly off the child's pipe — no race against the host.json write. One tagged line. The GUI
  // token (#730) goes ONLY here (Rust's private pipe) — never to host.json or the stderr log below.
  process.stdout.write(formatReadyLine({ url: host.url, token: host.token, guiToken: host.guiToken }) + "\n");
  process.stderr.write(`[slidecraft-host] listening ${host.url}${metricsPath ? ` (metrics → ${metricsPath})` : ""}\n`);

  let closing = false;
  const shutdown = (sig: string): void => {
    if (closing) return;
    closing = true;
    process.stderr.write(`[slidecraft-host] ${sig} → shutting down\n`);
    host.close().finally(() => process.exit(0));
  };
  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  // The app holds the other end of our stdin. However it ends (a crash, the Task Manager), the pipe closes and we go too:
  // Windows does not end a child with its parent, and a left-over host keeps running with nobody to approve anything.
  if (process.env.SLIDECRAFT_EXIT_WITH_STDIN === "1") {
    process.stdin.on("end", () => shutdown("stdin closed"));
    process.stdin.on("error", () => shutdown("stdin closed"));
    process.stdin.resume();
  }
}

main().catch((e) => {
  process.stderr.write(`[slidecraft-host] fatal: ${e instanceof Error ? e.message : String(e)}\n`);
  process.exit(1);
});
