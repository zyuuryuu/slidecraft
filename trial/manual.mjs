// TRIAL ONLY (#1038): node trial/manual.mjs <how> <old> <new...> — overwrite the installed app while an AI app is using
// the bundled MCP server. how = wizard | silent | uninstall | wizard-app-open (our own window open instead of an AI app).
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
const [how, old, ...news] = process.argv.slice(2);
const dir = join(process.env.LOCALAPPDATA, "SlideCraft"), node = join(dir, "node.exe"), F = (f) => resolve("trial-out", f);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (f) => (existsSync(f) ? createHash("sha256").update(readFileSync(f)).digest("hex").slice(0, 12) : "missing");
const ps = (c) => { const r = spawnSync("powershell", ["-NoProfile", "-Command", c], { encoding: "utf8" }); return (r.stdout + r.stderr).trim(); };
const state = () => ({ files: existsSync(dir) ? readdirSync(dir) : "no folder", node: sha(node), registered: ps("(Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\SlideCraft -ErrorAction SilentlyContinue).DisplayVersion"),
  onPath: ps("[Environment]::GetEnvironmentVariable('Path','User') -split ';' | Where-Object { $_ -match 'SlideCraft' }"), nodeRuns: spawnSync(node, ["--version"], { encoding: "utf8" }).stdout?.trim() ?? "no" });
execFileSync(F(old), ["/S"]);
console.log("before", JSON.stringify(state()));
function server() {
  let buf = "", id = 0; const p = spawn(node, [join(dir, "cli.cjs")], { windowsHide: true }); let exited = null;
  p.stdout.on("data", (d) => (buf += d)); p.stderr.resume(); p.stdin.on("error", () => {}); p.on("exit", (c) => (exited = c));
  const ask = async (method, params) => { const n = ++id; if (exited !== null) return `exited ${exited}`; p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n"); for (let t = 0; t < 120; t++) { if (buf.includes(`"id":${n}`)) return true; await sleep(250); } return false; };
  return { p, ask };
}
const init = (s) => s.ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "trial", version: "1" } });
const held = [];
if (how === "wizard-app-open") { spawn(join(dir, "diagram-pipeline-desktop.exe"), [], { detached: true, stdio: "ignore" }).unref(); await sleep(12000); }
else { const s = server(); console.log("server answers before:", await init(s)); held.push(s); }
for (const n of news) {
  const t = Date.now();
  if (how.startsWith("wizard")) { const r = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "trial/drive-installer.ps1", F(n)], { encoding: "utf8" }); console.log(r.stdout + r.stderr); }
  else { const r = spawnSync(F(n), ["/S"], { timeout: 90000 }); console.log("silent exit", r.status, r.error?.message ?? ""); }
  console.log(`after ${n} (${Date.now() - t} ms)`, JSON.stringify(state()));
  for (const [i, s] of held.entries()) console.log(`server ${i} still answers:`, await s.ask("tools/list", {}));
  if (how !== "wizard-app-open" && news.length > 1) { const s = server(); console.log("new server answers:", await init(s)); held.push(s); }
}
if (how === "uninstall") {
  const un = () => { spawnSync(join(dir, "uninstall.exe"), ["/S", `_?=${dir}`], { timeout: 60000 }); return state(); };
  held.forEach((s) => s.p.kill()); await sleep(1500); console.log("after uninstall", JSON.stringify(un()));
}
console.log("processes", ps("Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'SlideCraft' } | ForEach-Object { $_.Name }"));
process.exit(0);
