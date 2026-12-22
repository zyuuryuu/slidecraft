/**
 * browser-confine.ts — the command-line flags that confine the user's own headless Chrome/Edge while it draws for us
 * (#109). Shared by the screenshots (slide-raster) and the PDF (pdf-print), so the confinement exists once (R8).
 */
export function confinedBrowserArgs(profileDir: string, env: NodeJS.ProcessEnv): string[] {
  return [
    "--headless",
    "--hide-scrollbars",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--disable-extensions",
    "--disable-sync",
    "--disable-background-networking",
    "--no-first-run",
    "--no-default-browser-check",
    `--user-data-dir=${profileDir}`,
    // Network kill-switch: every HTTP(S)/WS request is forced through a proxy on a closed local
    // port (covers direct-IP URLs), and DNS resolves nothing (belt & suspenders). file:// and
    // data: — all the page needs — bypass proxies by definition.
    "--proxy-server=http://127.0.0.1:9",
    "--host-resolver-rules=MAP * ~NOTFOUND",
    ...(env["SLIDECRAFT_BROWSER_NO_SANDBOX"] === "1" ? ["--no-sandbox"] : []),
  ];
}
