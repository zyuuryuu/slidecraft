// TRIAL ONLY (#1033): drive the real macOS app; run on a GitHub macOS runner.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
const T = "/tmp/trial", SHOTS = "trial-shots", APP = process.argv[2];
fs.mkdirSync(T, { recursive: true }); fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await f(); if (v) return v; await sleep(200); } return null; };
const osa = (s, timeout = 20000) => { const r = spawnSync("osascript", ["-e", s], { encoding: "utf8", timeout }); return (r.stdout + r.stderr).trim() || `ok(${r.status ?? r.signal})`; };
const osaBg = (s) => spawnSync("bash", ["-c", 'nohup osascript -e "$0" >/tmp/trial/osa.txt 2>&1 &', s]);
const pid = () => spawnSync("pgrep", ["-f", `${APP}/Contents/MacOS/`], { encoding: "utf8" }).stdout.trim();
const gone = (ms) => until(() => !pid(), ms);
const shot = (n) => spawnSync("screencapture", ["-x", "-t", "jpg", `${SHOTS}/${n}.jpg`]);
async function js(expr) {
  fs.rmSync(`${T}/out.txt`, { force: true });
  fs.writeFileSync(`${T}/tmp.js`, `(async()=>{let r;try{r=await(${expr})}catch(e){r="ERR "+e}window.__TAURI_INTERNALS__.invoke("trial_report",{text:String(r)})})()`);
  fs.renameSync(`${T}/tmp.js`, `${T}/in.js`);
  return until(() => fs.existsSync(`${T}/out.txt`) && fs.readFileSync(`${T}/out.txt`, "utf8"), 8000);
}
const click = (label) => js(`(()=>{const b=[...document.querySelectorAll("button")].find(b=>b.textContent.includes(${JSON.stringify(label)}));if(!b)return "NO BUTTON "+document.body.innerText.slice(0,300);b.click();return "clicked"})()`);
const dialog = () => js(`[...document.querySelectorAll("[role=dialog]")].map(d=>d.innerText.replace(/\\n+/g," | ")).join(" ## ")||"none"`);
const results = [];
const check = (name, ok, info = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}  ${String(info).slice(0, 300)}`); };
async function launch(dirty) {
  spawnSync("pkill", ["-9", "-f", `${APP}/Contents/MacOS/`]); await gone();
  fs.rmSync(`${T}/err.txt`, { force: true });
  execFileSync("open", ["--stderr", `${T}/err.txt`, APP]);
  await until(async () => (await js("document.readyState")) === "complete", 40000);
  await until(async () => (await js(`document.querySelectorAll("button").length`)) > 3);
  await sleep(1500);
  if (!dirty) return;
  await click("原稿を貼る"); await sleep(700);
  const typed = await js(`(()=>{const t=document.querySelector("[role=dialog] .cm-content");if(!t)return "NO EDITOR";t.focus();const d=new DataTransfer();d.setData("text/plain","# Plan\\n\\n- one\\n\\n---\\n\\n# Budget\\n\\n- two\\n");t.dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true}));return t.innerText.slice(0,40)})()`);
  if (!typed?.includes("Plan")) console.log("   editor:", typed);
  await sleep(500);
  const c = await click("スライドにする"); await sleep(1000);
  if (c !== "clicked") console.log("   setup:", c);
}
const asked = () => until(async () => { const d = await dialog(); return d && d.includes("保存しますか") ? d : null; }, 10000);
const front = () => osa('tell application "System Events" to name of first process whose frontmost is true');
const QUIT = 'tell application "SlideCraft" to quit';
const scen = {
  async before() {
    fs.writeFileSync(`${T}/nohook`, ""); await launch(true); osaBg(QUIT);
    check("before the fix: quitting with unsaved work closes at once (reproduced)", await gone(8000)); fs.rmSync(`${T}/nohook`);
  },
  async clean() {
    await launch(false); const t = Date.now(); osaBg(QUIT);
    check("nothing unsaved: quits without asking", await gone(8000), `${Date.now() - t} ms; ${fs.readFileSync(`${T}/err.txt`, "utf8").trim().split("\n").pop()}`);
  },
  async cancelThenDiscard() {
    await launch(true); osaBg(QUIT); const d = await asked(); shot("1-quit-asks");
    check("quit event: asks", d, d ?? await dialog()); await click("キャンセル"); await sleep(1500);
    check("cancel: still running, slides still there", pid() && (await js("document.body.innerText")).includes("Budget"), "osascript said: " + fs.readFileSync(`${T}/osa.txt`, "utf8").trim());
    osaBg(QUIT); check("second quit asks again", await asked()); await click("保存しない"); check("don't save: quits", await gone(8000));
  },
  async dock() {
    for (const how of ["behind", "minimized", "hidden"]) {
      await launch(true);
      osa('tell application "Finder" to activate');
      if (how === "minimized") console.log("  ", osa('tell application "System Events" to tell process "SlideCraft" to set value of attribute "AXMinimized" of window 1 to true'));
      if (how === "hidden") console.log("  ", osa('tell application "System Events" to set visible of process "SlideCraft" to false'));
      await sleep(1500);
      const r = osa(`tell application "System Events" to tell process "Dock"
  set theIcon to first UI element of list 1 whose name is "SlideCraft"
  perform action "AXShowMenu" of theIcon
  delay 1
  set n to name of menu items of menu 1 of theIcon
  click (first menu item of menu 1 of theIcon whose name is "Quit")
  return n
end tell`);
      const d = await asked(); await sleep(1000); const f = front(); shot(`2-dock-${how}`);
      check(`Dock > Quit, window ${how}: asks`, d, r); check(`   and the window is in front`, f === "SlideCraft" || f.includes("diagram"), f + " min=" + osa('tell application "System Events" to tell process "SlideCraft" to get value of attribute "AXMinimized" of window 1'));
      await click("キャンセル"); await sleep(800); check("   cancel keeps it", pid());
    }
  },
  async cmdQ() {
    await launch(true); osa('tell application "SlideCraft" to activate'); await sleep(800);
    osa('tell application "System Events" to keystroke "q" using command down'); check("Cmd+Q asks", await asked()); await click("保存しない"); check("   don't save: quits", await gone(8000));
  },
  async closeButton() {
    await launch(true); const b = 'tell application "System Events" to tell process "SlideCraft" to click (first button of window 1 whose subrole is "AXCloseButton")';
    console.log("  ", osa(b)); check("close button asks", await asked());
    osaBg(QUIT); await sleep(2000); check("quit while the question is up: one question, still running", pid() && !(await dialog()).includes("##"));
    await click("保存しない"); check("   don't save: quits", await gone(8000));
  },
  async save() {
    await launch(true); osaBg(QUIT); await asked(); await click("保存する"); await sleep(3000); shot("3-save-panel");
    osa('tell application "System Events" to key code 53'); await sleep(1500); check("backing out of the save panel keeps the app", pid() && (await dialog()) === "none", await dialog());
    osaBg(QUIT); await asked(); await click("保存する"); await sleep(3000);
    osa('tell application "System Events" to keystroke return'); const g = await gone(10000); if (!g) shot("3-save-stuck");
    const found = spawnSync("bash", ["-c", "find ~ -name '*.scft' -mmin -2 -size +0 2>/dev/null | head"], { encoding: "utf8" }).stdout.trim();
    check("save: the file is written, then the app quits", g && found, found);
  },
  async logout() {
    await launch(true); osa('tell application "Finder" to activate');
    osaBg('tell application "loginwindow" to «event aevtrlgo»'); const d = await asked(); await sleep(1000); shot("4-logout-asks");
    check("log out: asks", d, fs.readFileSync(`${T}/osa.txt`, "utf8")); await click("キャンセル"); await sleep(4000); shot("5-logout-cancelled");
    const alive = () => pid() && spawnSync("pgrep", ["-x", "Dock"]).status === 0 && spawnSync("pgrep", ["-x", "Finder"]).status === 0;
    for (let i = 1; i <= 6; i++) { await sleep(15000); console.log(`   ${i * 15}s app=${pid()} dock+finder=${!!alive()} osa=${fs.readFileSync(`${T}/osa.txt`, "utf8").trim()}`); }
    shot("6-logout-90s"); check("   cancel: app and session stay for 90 s", alive());
    console.log(spawnSync("bash", ["-c", "log show --last 3m --style compact --predicate 'process == \"loginwindow\"' 2>/dev/null | grep -iE 'logout|quit|cancel|terminat|abort' | tail -40 | cut -c1-260"], { encoding: "utf8", timeout: 60000 }).stdout);
  },
};
const only = process.argv.slice(3);
for (const [n, f] of Object.entries(scen)) { if (only.length ? !only.includes(n) : n === 'logout') continue; console.log("== " + n); try { await f(); } catch (e) { check(n + " threw", false, e.stack); shot("err-" + n); } }
spawnSync("pkill", ["-9", "-f", `${APP}/Contents/MacOS/`]);
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
