// TRIAL ONLY: drive the real Windows app. WebView2 through CDP, native dialogs through PowerShell.
import { spawnSync, spawn } from "node:child_process";
import fs from "node:fs";
import { chromium } from "@playwright/test";
export const SHOTS = "trial-shots"; fs.mkdirSync(SHOTS, { recursive: true });
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const until = async (f, ms = 15000, step = 150) => { const t = Date.now(); while (Date.now() - t < ms) { try { const v = await f(); if (v) return v; } catch { /* again */ } await sleep(step); } return null; };
export const ps = (script, timeout = 60000) => {
  const r = spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8;" + script], { encoding: "utf8", timeout });
  return ((r.stdout ?? "") + (r.stderr ? " ERR:" + r.stderr.slice(0, 600) : "")).trim();
};
const W = `Add-Type -TypeDefinition @'
using System;using System.Text;using System.Collections.Generic;using System.Runtime.InteropServices;
public class W{public delegate bool P(IntPtr h,IntPtr l);
[DllImport("user32.dll")]public static extern bool EnumWindows(P p,IntPtr l);
[DllImport("user32.dll")]public static extern bool EnumChildWindows(IntPtr w,P p,IntPtr l);
[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern int GetClassName(IntPtr h,StringBuilder s,int n);
[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern int GetWindowText(IntPtr h,StringBuilder s,int n);
[DllImport("user32.dll")]public static extern bool IsWindowVisible(IntPtr h);
[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);
[DllImport("user32.dll")]public static extern uint GetWindowThreadProcessId(IntPtr h,out uint p);
[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,string l);
[DllImport("user32.dll",CharSet=CharSet.Unicode)]public static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,StringBuilder l);
[DllImport("user32.dll",EntryPoint="SendMessageW")]public static extern IntPtr Sel(IntPtr h,uint m,IntPtr w,IntPtr l);
[DllImport("user32.dll")]public static extern bool PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);
[DllImport("user32.dll")]public static extern IntPtr GetDlgItem(IntPtr h,int id);
public static string C(IntPtr h){var s=new StringBuilder(256);GetClassName(h,s,256);return s.ToString();}
public static string T(IntPtr h){var s=new StringBuilder(2048);SendMessage(h,0x0D,(IntPtr)2048,s);return s.ToString();}
public static List<IntPtr> Top(string cls){var r=new List<IntPtr>();EnumWindows((h,l)=>{if(IsWindowVisible(h)&&C(h)==cls&&T(h)!="System Properties")r.Add(h);return true;},IntPtr.Zero);return r;}
public static List<IntPtr> Kids(IntPtr w,string cls){var r=new List<IntPtr>();EnumChildWindows(w,(h,l)=>{if(cls==null||C(h)==cls)r.Add(h);return true;},IntPtr.Zero);return r;}}
'@
`;
export const win = (s) => ps(W + s);
/** The native dialogs on screen: title + texts. */
export const dialogs = () => win(`foreach($h in [W]::Top('#32770')){ '['+[W]::T($h)+'] '+(([W]::Kids($h,$null)|%{[W]::T($_)}|?{$_ -and $_.Length -gt 1}|select -First 14) -join ' | ') }`);
/** Fill the file dialog and press its default button. path null = only report; "ESC" = cancel. Returns "title :: suggested name". */
export async function fileDialog(path, { overwrite = false } = {}) {
  const seen = await until(() => { const r = win(`$d=[W]::Top('#32770'); if($d.Count){ $h=$d[0]; $e=[W]::Kids($h,'Edit')|select -First 1; [W]::T($h)+' :: '+[W]::T($e) }`); return r.includes("::") && r; }, 45000, 400);
  if (!seen) return "NO DIALOG " + dialogs();
  await sleep(500);
  if (path === null) return seen;
  if (path === "ESC") { win(`$h=[W]::Top('#32770')[0]; [void][W]::PostMessage($h,0x111,[IntPtr]2,[IntPtr]::Zero)`); await sleep(800); return seen; }
  win(`$h=[W]::Top('#32770')[0]; $e=[W]::Kids($h,'Edit')|select -First 1; [void][W]::Sel($e,0xB1,[IntPtr]0,[IntPtr](-1)); [void][W]::SendMessage($e,0xC2,[IntPtr]1,'${path.replace(/'/g, "''")}'); Start-Sleep -m 300; [void][W]::PostMessage($h,0x111,[IntPtr]1,[IntPtr]::Zero)`);
  await sleep(1200);
  const left = dialogs();
  if (left) { console.log("   dialog left:", left.slice(0, 400)); if (overwrite) { win(`$h=[W]::Top('#32770')|select -First 1; [void][W]::SetForegroundWindow($h); (New-Object -ComObject WScript.Shell).SendKeys('%y')`); await sleep(1000); console.log("   then:", dialogs().slice(0, 200)); } }
  return seen;
}
export const screen = (n) => ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.SystemInformation]::VirtualScreen; $m=New-Object Drawing.Bitmap $b.Width,$b.Height; $g=[Drawing.Graphics]::FromImage($m); $g.CopyFromScreen(0,0,0,0,$m.Size); $m.Save((Join-Path (Get-Location) '${SHOTS}/${n}.jpg'),[Drawing.Imaging.ImageFormat]::Jpeg)`);
export const results = [];
export const check = (name, ok, info = "") => { results.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${String(info).replace(/\s+/g, " ").slice(0, 700)}`); };
export const app = { page: null, browser: null, errors: [], exe: "" };
export const procs = (n) => ps(`Get-CimInstance Win32_Process -Filter "Name='${n}'" | %{ "$($_.ProcessId) $([int]($_.WorkingSetSize/1MB))MB $($_.CommandLine)" }`);
export const exeName = () => app.exe.split("\\").pop();
export async function kill() { try { await app.browser?.close(); } catch { /* gone */ } spawnSync("taskkill", ["/F", "/T", "/IM", exeName()]); await sleep(1200); ps(`Remove-Item "$env:LOCALAPPDATA/com.slidecraft.desktop/recovery/*" -Force -ea 0`); }
export async function attach(t0 = Date.now()) {
  const b = await until(() => chromium.connectOverCDP("http://127.0.0.1:9222"), 60000);
  if (!b) { check("attach to the app", false, procs(exeName())); console.log("webview:", procs("msedgewebview2.exe").slice(0, 1500), "ports:", ps("Get-NetTCPConnection -State Listen | %{$_.LocalPort}").replace(/\s+/g, " ")); screen("no-attach"); throw new Error("not attached"); }
  app.browser = b;
  app.page = await until(() => b.contexts()[0]?.pages().find((p) => !p.url().startsWith("devtools")), 20000);
  app.page.setDefaultTimeout(15000);
  app.page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") { app.errors.push(m.text().slice(0, 300)); } });
  app.page.on("pageerror", (e) => app.errors.push("PAGEERROR " + String(e).slice(0, 300)));
  await until(() => app.page.evaluate(() => document.querySelectorAll("button").length > 3), 30000, 50);
  return Date.now() - t0;
}
/** file = open that document the way Explorer does; else the .exe. */
export async function launch(file) {
  const t = Date.now();
  if (file) ps(`Start-Process -FilePath '${file.replace(/'/g, "''")}'`);
  else spawn(app.exe, [], { detached: true, stdio: "ignore" }).unref();
  const ms = await attach(t);
  return ms;
}
export const errs = (label) => { if (app.errors.length) console.log(`   console (${label}):`, [...new Set(app.errors)].join(" ## ").slice(0, 1500)); app.errors.length = 0; };
export const btn = (name, o = {}) => app.page.getByRole("button", { name, ...o });
export const text = () => app.page.evaluate(() => document.body.innerText.replace(/\s*\n+\s*/g, " | "));
export async function menu(name) { await btn(/📁 ファイル/).click(); await sleep(400); await app.page.getByRole("menuitem", { name }).click(); }
export async function seed(md) {
  const p = app.page;
  await btn("📝 原稿入力", { exact: true }).click();
  await p.locator(".cm-editor .cm-content").first().click();
  await p.keyboard.press("Control+a"); await p.keyboard.insertText(md);
  const b = btn(/スライドにする/); await until(() => b.isEnabled(), 60000);
  await sleep(500); await b.click();
  await until(async () => (await p.getByRole("dialog").count()) === 0, 30000);
}
