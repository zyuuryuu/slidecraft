// TRIAL ONLY (#120): node trial/scenario.mjs <scenario> — install the old version, optionally keep the bundled MCP
// server running the way an AI app does, let the app update itself, then report what is on disk and still running.
import { spawn, execFileSync, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
const [name] = process.argv.slice(2);
const win = process.platform === "win32";
const S = {
  "nsis-idle": { old: "old.exe", new: "new.exe", key: "windows-x86_64-nsis", reject: true },
  "nsis-held": { old: "old.exe", new: "new.exe", key: "windows-x86_64-nsis", held: true },
  "nsis-held-rename": { old: "old.exe", new: "new-rename.exe", key: "windows-x86_64-nsis", held: true },
  "msi-idle": { old: "old.msi", new: "new.msi", key: "windows-x86_64-msi" },
  "msi-held": { old: "old.msi", new: "new.msi", key: "windows-x86_64-msi", held: true },
  "appimage-held": { old: "old.AppImage", new: "new.AppImage", key: "linux-x86_64-appimage", held: true },
}[name];
const files = resolve("trial-out"), rep = resolve("trial-report"); mkdirSync(rep, { recursive: true });
const report = { name }; process.on("SIGINT", () => console.log("scenario got SIGINT")); process.on("SIGHUP", () => console.log("scenario got SIGHUP")); const log = join(rep, "app.log");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readLog = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []);
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return Date.now() - t; await sleep(500); } return -1; };
const sha = (f) => (existsSync(f) ? createHash("sha256").update(readFileSync(f)).digest("hex").slice(0, 12) : "missing");
const ps = (cmd) => { const r = spawnSync("powershell", ["-NoProfile", "-Command", cmd], { encoding: "utf8" }); return (r.stdout + r.stderr).trim(); };

let manifest;
const server = createServer((q, r) => {
  if (q.url === "/latest.json") { r.setHeader("content-type", "application/json"); return r.end(JSON.stringify(manifest)); }
  try { const b = readFileSync(join(files, q.url.slice(1))); r.setHeader("content-length", b.length); r.end(b); } catch { r.statusCode = 404; r.end(); }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://127.0.0.1:${server.address().port}`;
const man = (file, sig = `${file}.sig`, version = "0.6.2") => ({ version, platforms: { [S.key]: { url: `${base}/${file}`, signature: readFileSync(join(files, sig), "utf8") } } });

// 1. install the old version
let dir, exe, node, cli;
if (S.old.endsWith(".exe")) { execFileSync(join(files, S.old), ["/S"]); dir = join(process.env.LOCALAPPDATA, "SlideCraft"); }
else if (S.old.endsWith(".msi")) { execFileSync("msiexec", ["/i", join(files, S.old), "/quiet", "/norestart"]); dir = join(process.env.ProgramFiles, "SlideCraft"); }
if (win) {
  report.dirBefore = readdirSync(dir);
  exe = join(dir, report.dirBefore.find((f) => /\.exe$/i.test(f) && !/^(node|uninstall|llamafile)/i.test(f))); node = join(dir, "node.exe"); cli = join(dir, "slidecraft-mcp.cmd");
} else { exe = resolve("SlideCraft.AppImage"); copyFileSync(join(files, S.old), exe); chmodSync(exe, 0o755); node = exe; }
report.nodeBefore = sha(node);

// 2. the AI app's side: the bundled MCP server, stdin open
let held, buf = "", id = 0; const heldExit = [];
const ask = async (method, params) => {
  const n = ++id; held.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n");
  const ms = await until(() => buf.includes(`"id":${n}`), 60000); return ms >= 0;
};
if (S.held) {
  if (win) held = spawn(node, [join(dir, "cli.cjs")], { windowsHide: true }); // own hidden console, as a GUI AI app would
  else { execFileSync(exe, ["--appimage-help"], { stdio: "ignore" }); 
    const m = spawn(exe, ["--appimage-mount"]); let mnt = ""; m.stdout.on("data", (d) => (mnt += d)); await until(() => mnt.includes("\n"), 20000); mnt = mnt.trim();
    held = spawn(join(mnt, "usr/bin/slidecraft-mcp"), []); report.mount = mnt; }
  held.stdout.on("data", (d) => (buf += d)); held.stderr.on("data", (d) => (report.heldStderr = ((report.heldStderr ?? "") + d).slice(-600))); held.on("exit", (c) => heldExit.push(c)); held.stdin.on("error", () => {});
  report.heldInitialized = await ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "trial", version: "1" } });
  held.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  report.heldAnswersBefore = await ask("tools/list", {}); report.heldPid = held.pid;
}
const env = { ...process.env, SLIDECRAFT_TRIAL_UPDATE: `${base}/latest.json`, SLIDECRAFT_TRIAL_LOG: log };
const killApp = () => win ? spawnSync("taskkill", ["/F", "/T", "/IM", exe.split("\\").pop()]) : spawnSync("pkill", ["-f", "usr/bin/"]);

// 3. forged updates must be refused
if (S.reject) {
  report.rejected = {};
  const cases = {
    "signed by another key": man(S.new, `${S.new}.otherkey.sig`),
    "file swapped": man("new-rename.exe", `${S.new}.sig`),
    "older signature announced as a newer version": man(S.new, undefined, "9.9.9"),
  };
  for (const [k, m] of Object.entries(cases)) {
    manifest = m; const n = readLog().length; spawn(exe, [], { env, detached: true, stdio: "ignore" }).unref();
    await until(() => readLog().slice(n).some((l) => /^error|before-exit/.test(l)), 60000);
    report.rejected[k] = readLog().slice(n).filter(Boolean); killApp(); await sleep(2000);
  }
}

// 4. the real update
manifest = man(S.new); const from = readLog().length;
spawn(exe, [], { env, detached: true, stdio: "ignore" }).unref();
// Windows relaunches the app through Explorer, without our environment → no log line; look at the process instead.
const relaunched = () => win
  ? ps(`Get-Process | Where-Object { $_.Path -eq '${exe}' } | ForEach-Object { $_.MainModule.FileVersionInfo.ProductVersion }`).includes("0.6.2")
  : readLog().slice(from).includes("running 0.6.2");
report.relaunchedMs = await until(relaunched, 90000);
await sleep(4000);
report.log = readLog().slice(from); if (S.held) report.heldExitCodes = heldExit;
console.log("after update", JSON.stringify(report));
if (win) {
  writeFileSync("shot.ps1", `Add-Type -AssemblyName System.Windows.Forms,System.Drawing;$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds;$i=New-Object System.Drawing.Bitmap $b.Width,$b.Height;[System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$b.Size);$i.Save('${join(rep, "screen.png")}')`);
  spawnSync("powershell", ["-NoProfile", "-File", "shot.ps1"]);
  report.windows = ps("Get-Process | Where-Object MainWindowTitle | ForEach-Object { $_.ProcessName + ' | ' + $_.MainWindowTitle }").split(/\r?\n/);
  // What the dialogs on screen say (top-level windows of the installers and their child controls).
  writeFileSync("ui.ps1", `Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$c=[System.Windows.Automation.Condition]::TrueCondition
foreach($w in [System.Windows.Automation.AutomationElement]::RootElement.FindAll('Children',$c)){
 $p=(Get-Process -Id $w.Current.ProcessId).ProcessName
 if($p -match 'installer|msiexec|setup'){ "[$p] $($w.Current.Name)"; foreach($e in $w.FindAll('Descendants',$c)){ if($e.Current.Name){ "  $($e.Current.ControlType.ProgrammaticName): $($e.Current.Name)" } } }
}`);
  const ui = spawnSync("powershell", ["-NoProfile", "-File", "ui.ps1"], { encoding: "utf8" }); report.dialogs = (ui.stdout + ui.stderr).trim().split(/\r?\n/);
  report.related = ps("Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'node|slidecraft|diagram|msiexec|setup|installer' } | ForEach-Object { [string]$_.ProcessId + ' ' + $_.CommandLine }").split(/\r?\n/);
  report.exeVersion = ps(`(Get-Item '${exe}').VersionInfo.ProductVersion`);
  report.registered = ps("Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*,HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* -ErrorAction SilentlyContinue | Where-Object DisplayName -match SlideCraft | ForEach-Object { $_.DisplayName + ' ' + $_.DisplayVersion }").split(/\r?\n/);
  report.pendingRename = ps("(Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager').PendingFileRenameOperations | Select-String SlideCraft").split(/\r?\n/).filter(Boolean);
  report.dirAfter = readdirSync(dir);
}
report.nodeAfter = sha(node); report.nodeReplaced = report.nodeBefore !== report.nodeAfter;
if (S.held) { report.heldExited = heldExit.length > 0; report.heldStillAnswers = !report.heldExited && (await ask("tools/list", {})); }
writeFileSync(join(rep, "report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
process.exit(0);
