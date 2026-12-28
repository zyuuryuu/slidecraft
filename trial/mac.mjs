// TRIAL ONLY: drive the real macOS app from the .dmg contents in /Applications.
import { spawnSync, spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
const T = "/tmp/trial", SHOTS = "trial-shots", APP = "/Applications/SlideCraft.app", BIN = `${APP}/Contents/MacOS/`;
fs.mkdirSync(T, { recursive: true }); fs.mkdirSync(SHOTS, { recursive: true });
const D = path.join(os.homedir(), "Documents", "資料 (案)&提案"); fs.mkdirSync(D, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 15000, step = 200) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await f(); if (v) return v; await sleep(step); } return null; };
const sh = (c, timeout = 60000) => { const r = spawnSync("bash", ["-c", c], { encoding: "utf8", timeout }); return (r.stdout + r.stderr).trim(); };
const osa = (s) => { const r = spawnSync("osascript", ["-e", s], { encoding: "utf8", timeout: 25000 }); return (r.stdout + r.stderr).trim() || `ok(${r.status ?? r.signal})`; };
const shot = (n) => spawnSync("screencapture", ["-x", "-t", "jpg", `${SHOTS}/mac-${n}.jpg`]);
const main = () => sh(`pgrep -f "${BIN}" | while read p; do ps -o pid=,command= -p $p; done | grep -v "/node" `);
const res = []; const check = (n, ok, i = "") => { res.push(!!ok); console.log(`${ok ? "PASS" : "FAIL"}  ${n}  ${String(i).replace(/\s+/g, " ").slice(0, 600)}`); };
async function js(expr, ms = 10000) {
  fs.rmSync(`${T}/out.txt`, { force: true });
  fs.writeFileSync(`${T}/tmp.js`, `(async()=>{let r;try{r=await(${expr})}catch(e){r="ERR "+e}window.__TAURI_INTERNALS__.invoke("trial_report",{text:String(r)})})()`);
  fs.renameSync(`${T}/tmp.js`, `${T}/in.js`);
  return until(() => fs.existsSync(`${T}/out.txt`) && (fs.readFileSync(`${T}/out.txt`, "utf8") || " "), ms, 60);
}
const text = async () => (await js(`document.body.innerText.replace(/\\s*\\n+\\s*/g," | ")`)) ?? "";
const click = (label) => js(`(()=>{const b=[...document.querySelectorAll("button,[role=menuitem]")].filter(b=>b.textContent.includes(${JSON.stringify(label)})).pop();if(!b)return "NO "+${JSON.stringify(label)};b.click();return "clicked"})()`);
const kill = async () => { sh(`pkill -9 -f "${BIN}"`); await sleep(1500); };
async function launch(file) { const t = Date.now(); console.log("  open:", sh(file ? `open "${file}"` : `open "${APP}"`) || "ok"); const ok = await until(async () => Number(await js(`document.querySelectorAll("button").length`, 1500)) > 3, 60000); return ok ? Date.now() - t : null; }
async function menu(label) { await js(`(()=>{const b=[...document.querySelectorAll("button")].find(b=>b.textContent.includes("📁 ファイル"));for(const t of ["pointerdown","mousedown","pointerup","mouseup","click"])b.dispatchEvent(new (t.startsWith("pointer")?PointerEvent:MouseEvent)(t,{bubbles:true,cancelable:true,button:0,detail:1}));return 1})()`); await sleep(700); const r = await click(label); if (r !== "clicked") { console.log("   menu:", r); shot("menu"); } }
const names = () => osa(`tell application "System Events" to tell (first process whose bundle identifier is "com.slidecraft.desktop") to get name of every UI element of sheet 1 of window 1`);
async function savePanel(file) {
  await sleep(2500); const nm = osa(`tell application "System Events" to tell (first process whose bundle identifier is "com.slidecraft.desktop") to get value of text field 1 of (first window whose value of attribute "AXSubrole" is not "AXStandardWindow")`);
  osa(`tell application "SlideCraft" to activate`); await sleep(400);
  if (!file) { osa('tell application "System Events" to key code 53'); await sleep(1000); return nm; }
  spawnSync("pbcopy", [], { input: path.dirname(file), env: { ...process.env, LANG: "en_US.UTF-8" } }); osa('tell application "System Events" to keystroke "g" using {command down, shift down}'); await sleep(1200); osa('tell application "System Events" to keystroke "v" using command down'); await sleep(600); osa('tell application "System Events" to key code 36'); await sleep(1200);
  spawnSync("pbcopy", [], { input: path.basename(file), env: { ...process.env, LANG: "en_US.UTF-8" } }); osa('tell application "System Events" to keystroke "a" using command down'); osa('tell application "System Events" to keystroke "v" using command down'); await sleep(400); shot("panel"); osa('tell application "System Events" to key code 36'); await sleep(1800); return nm;
}
import { exportsLandIn } from "./docs.mjs";
const TPL = path.join("public/templates/slide", fs.readdirSync("public/templates/slide").find((f) => f.endsWith(".pptx")));
const size = (f) => (fs.existsSync(f) ? fs.statSync(f).size : 0);
const MD = "# 移行計画レビュー\n\n---\n\n# 現状分析\n\n- 月間は73パーセント\n- 応答は3.2秒\n\n---\n\n# 流れ\n\n```mermaid\nflowchart LR\n  A[申込] --> B[審査] --> C[契約]\n```\n";
async function seed(md = MD) {
  await click("原稿入力"); await sleep(900);
  const r = await js(`(()=>{const t=document.querySelector(".cm-content");if(!t)return "NO EDITOR";t.focus();const d=new DataTransfer();d.setData("text/plain",${JSON.stringify(md)});t.dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true}));return "ok"})()`); if (r !== "ok") console.log("  ", r);
  await sleep(1200); await click("スライドにする"); await until(async () => (await js(`document.querySelectorAll("[role=dialog]").length`)) === "0", 30000);
}
const scen = {
  async start() { for (const n of ["first", "second"]) { const ms = await launch(); check(`${n} start`, ms, `${ms} ms`); await sleep(2000); shot(n); await kill(); } console.log(sh(`codesign -dv ${APP} 2>&1 | head -5; spctl -a -vv ${APP}; mdls -name kMDItemContentType -name kMDItemContentTypeTree "${APP}" | head`)); },
  async files() {
    await launch(); await seed(); shot("deck"); const f = path.join(D, "提案 第1版.scft");
    await menu("プロジェクトを保存"); console.log("suggested:", await savePanel(f)); check("project saved", size(f) > 1000, size(f) + " " + sh(`ls -la "${D}" ~/Documents`)); shot("saved");
    if (!size(f)) return kill();
    const m0 = fs.statSync(f).mtimeMs; osa(`tell application "SlideCraft" to activate`); osa('tell application "System Events" to keystroke "s" using command down'); await sleep(2500); check("Cmd+S writes back without a panel", fs.statSync(f).mtimeMs > m0, (await text()).slice(-200)); shot("cmd-s");
    await menu("名前を付けて保存"); console.log("save as:", await savePanel(path.join(D, "受け取った版.scft")));
    for (const [l, n] of [["PPTX", "出力.pptx"], ["📕 PDF", "出力.pdf"], ["PNG", "出力.zip"], ["Markdown", "原稿.md"]]) { await menu(l); if (/PDF|PNG/.test(l)) await sleep(7000); console.log(n, await savePanel(path.join(D, n))); await until(() => size(path.join(D, n)), 15000); check(n, size(path.join(D, n)) > 50, size(path.join(D, n))); if (!size(path.join(D, n))) { shot("fail-" + n.split(".")[1]); console.log((await text()).slice(-250)); } }
    console.log("mdls:", sh(`mdls -name kMDItemContentType "${f}"`)); fs.copyFileSync(f, path.join(D, "届いた版.scft")); sh(`open "${path.join(D, "届いた版.scft")}"`); check("double click while running", await until(async () => (await text()).includes("届いた版"), 12000), (await text()).slice(0, 200)); shot("warm");
    await kill(); const ms = await launch(f); check("double click, cold start", await until(async () => (await text()).includes("現状分析"), 12000), `${ms} ms ${(await text()).slice(0, 200)}`); await sleep(2500); check("still shown after 2.5 s", (await text()).includes("現状分析")); shot("cold"); await kill();
  },
  async readonly() { await launch(); await seed(); const f = path.join(D, "開いている.scft"); fs.mkdirSync(path.join(D, "x"), { recursive: true }); const d = path.join(D, "x"); const g = path.join(d, "a.scft"); fs.writeFileSync(g, "x"); fs.chmodSync(g, 0o444); sh(`chflags uchg "${g}"`); await menu("プロジェクトを保存"); console.log(await savePanel(g)); await sleep(800); osa('tell application "System Events" to keystroke "r" using command down'); await sleep(2500); shot("readonly"); const said = await text(); check("a locked file shows the reason", /保存できません|保存に失敗|書き込|権限|できませんでした/.test(said), said.slice(-300)); check("the locked file is untouched", size(g) === 1); sh(`chflags nouchg "${g}"`); await kill(); },
  async mcp() {
    await launch(); await sleep(2500); await seed(); const c = spawn(`${BIN}node`, [`${APP}/Contents/Resources/cli.cjs`]); let buf = ""; c.stdout.on("data", (d) => (buf += d)); c.stderr.on("data", (d) => console.log("   err", String(d).slice(0, 200)));
    const rpc = async (id, method, params) => { c.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...(id ? { id } : {}), method, params }) + "\n"); return id ? until(() => buf.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return {}; } }).find((m) => m.id === id), 30000) : null; };
    const i = await rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "trial-ai", version: "1" } }); check("MCP server", i?.result); await rpc(0, "notifications/initialized", {});
    await rpc(3, "tools/call", { name: "new_project", arguments: { markdown: MD } }); check("the app asks", await until(async () => (await text()).includes("接続を求めています"), 8000)); shot("approval"); await click("許可"); await sleep(1500); console.log(await js(`[...document.querySelectorAll("[role=dialog] button")].map(b=>b.textContent).join()`));
    const r = await rpc(4, "tools/call", { name: "new_project", arguments: { markdown: MD, templateBase64: fs.readFileSync(TPL).toString("base64") } }); check("works after approval", JSON.stringify(r).includes("docId"), JSON.stringify(r).slice(0, 300)); shot("mcp");
    const made = JSON.parse(r?.result?.content?.[0]?.text ?? "{}"); let n = 100; setTimeout(() => shot("mcp-export-20s"), 20000); await exportsLandIn(path.join(os.homedir(), "Documents"), (name, args) => rpc(++n, "tools/call", { name, arguments: { ...args, docId: made.docId } }), check); shot("mcp-exported"); c.kill(); await kill();
  },
  async crash() { await launch(); await sleep(2500); await seed(); await sleep(6000); const p = main().trim().split(/\s+/)[0]; process.kill(Number(p), "SIGKILL"); await sleep(4000); const left = sh(`pgrep -fl host.cjs`); check("no helper left after a crash", !left, left); const ms = await launch(); await sleep(2000); check("starts again", ms, ms); shot("recovery"); check("asks", (await text()).includes("保存していなかった資料"), (await text()).slice(-200)); await click("資料を戻す"); await sleep(2500); check("unsaved deck offered again", (await text()).includes("現状分析")); await kill(); },
};
for (const [n, f] of Object.entries(scen)) { console.log("\n== " + n); try { await f(); } catch (e) { check(n + " threw", false, e.stack); shot("err-" + n); } }
console.log(`${res.filter(Boolean).length}/${res.length} passed`); process.exit(0);
