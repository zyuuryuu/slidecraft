// TRIAL ONLY (#1038): node trial/manual.mjs <how> <old> <new...> — overwrite the installed app while an AI app is using
// the bundled MCP server. how = wizard | silent | uninstall | wizard-app-open (our own window open instead of an AI app).
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { openSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
const [spec, old, ...news] = process.argv.slice(2);
const [how, ...opt] = spec.split("+"), has = (o) => opt.includes(o); // e.g. wizard+keep, silent+uninstall, wizard+cancel+app
const dir = join(process.env.LOCALAPPDATA, "SlideCraft"), node = join(dir, "node.exe"), F = (f) => resolve("trial-out", f);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (f) => (existsSync(f) ? createHash("sha256").update(readFileSync(f)).digest("hex").slice(0, 12) : "missing");
const ps = (c) => { const r = spawnSync("powershell", ["-NoProfile", "-Command", c], { encoding: "utf8" }); return (r.stdout + r.stderr).trim(); };
const state = () => ({ files: existsSync(dir) ? readdirSync(dir) : "no folder", node: sha(node), registered: ps("(Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\SlideCraft -ErrorAction SilentlyContinue).DisplayVersion"),
  onPath: ps("[Environment]::GetEnvironmentVariable('Path','User') -split ';' | Where-Object { $_ -match 'SlideCraft' }"), folderExists: existsSync(dir), nodeRuns: spawnSync(node, ["--version"], { encoding: "utf8" }).stdout?.trim() ?? "no" });
execFileSync(F(old), ["/S"]);
console.log("before", JSON.stringify(state()));
function server() {
  let buf = "", id = 0; const p = has("cmd") ? spawn(join(dir, "slidecraft-mcp.cmd"), [], { windowsHide: true, shell: true }) : spawn(node, [join(dir, "cli.cjs")], { windowsHide: true }); let exited = null;
  p.stdout.on("data", (d) => (buf += d)); p.stderr.resume(); p.stdin.on("error", () => {}); p.on("exit", (c) => (exited = c));
  const ask = async (method, params) => { const n = ++id; if (exited !== null) return `exited ${exited}`; p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n"); for (let t = 0; t < 120; t++) { if (buf.includes(`"id":${n}`)) return true; await sleep(250); } return false; };
  return { p, ask };
}
// The way Windows runs it: the uninstaller copies itself away and returns at once, so wait for the registration to go.
const uninstall = async () => { spawnSync(join(dir, "uninstall.exe"), ["/S"]); let st; for (let i = 0; i < 20; i++) { await sleep(1500); st = state(); if (!st.registered) break; } await sleep(2000); return state(); };
const init = (s) => s.ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "trial", version: "1" } });
const held = [];
if (has("app")) { spawn(join(dir, "diagram-pipeline-desktop.exe"), [], { detached: true, stdio: "ignore" }).unref(); await sleep(12000); }
if (!has("idle")) { const s = server(); console.log("server answers before:", await init(s)); held.push(s); }
for (const n of news) {
  const t = Date.now();
  if (how === "wizard") { // Output goes to a file: a pipe would stay open for as long as any program the installer started.
    const log = `drive-${n}.log`, fd = openSync(log, "w");
    const r = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "trial/drive-installer.ps1", F(n), "stop", has("keep") ? "keep" : has("cancel") ? "cancel" : "default"], { stdio: ["ignore", fd, fd], timeout: 130000 });
    console.log("driver exit", r.status, r.error?.message ?? ""); console.log(readFileSync(log, "utf8"));
  }
  else { const r = spawnSync(F(n), how === "passive" ? ["/P", "/UPDATE"] : ["/S"], { timeout: 90000 }); console.log(how, "exit", r.status, r.error?.message ?? ""); }
  console.log(`after ${n} (${Date.now() - t} ms)`, JSON.stringify(state()));
  for (const [i, s] of held.entries()) console.log(`server ${i} still answers:`, await s.ask("tools/list", {}));
  if (!has("idle")) { const s = server(); console.log("new server answers:", await init(s)); held.push(s); }
}
if (has("uninstall-held")) { console.log("after uninstall while in use", JSON.stringify(await uninstall())); }
if (has("uninstall")) {
  held.forEach((s) => spawnSync("taskkill", ["/T", "/F", "/PID", String(s.p.pid)])); await sleep(1500); console.log("after uninstall", JSON.stringify(await uninstall()));
}
console.log("processes", ps("Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'SlideCraft' } | ForEach-Object { $_.Name }"));
process.exit(0);
