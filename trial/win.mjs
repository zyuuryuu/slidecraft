// TRIAL ONLY
import { spawnSync, spawn } from "node:child_process";
import fs from "node:fs"; import path from "node:path"; import os from "node:os";
import { app, attach, btn, check, dialogs, errs, exeName, fileDialog, kill, launch, menu, procs, ps, results, screen, seed, SHOTS, sleep, text, until, win } from "./lib.mjs";
const D = path.join(os.homedir(), "Documents", "資料 (案)＆提案"); fs.mkdirSync(D, { recursive: true });
const NSIS = path.resolve("installers", fs.readdirSync("installers").find((f) => f.endsWith("setup.exe")));
const OLD = path.resolve("installers060", fs.readdirSync("installers060")[0]);
const MD = `# 移行計画レビュー\n> 第2四半期\n\n---\n\n# 現状分析\n\n- 月間アクティブ率は73パーセント\n- 平均レスポンスは3.2秒\n\n---\n\n# 売上の推移\n\n\`\`\`diagram\ntype: xychart\nnodes: []\nxychart:\n  categories: [4月, 5月, 6月]\n  series:\n    - kind: bar\n      name: 売上\n      values: [120, 150, 180]\n\`\`\`\n\n---\n\n# まとめ\n\n- 次のステップを合意する\n`;
const uninstKey = `HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\SlideCraft`;
const where = () => ps(`(Get-ItemProperty '${uninstKey}').InstallLocation`).replace(/"/g, "");
const install = (exe, args = "/S") => { const t = Date.now(); const r = ps(`$p=Start-Process -FilePath '${exe}' -ArgumentList '${args}' -PassThru -Wait; $p.ExitCode`, 300000); return `exit ${r}, ${Date.now() - t} ms`; };
const setExe = () => { const d = where(); const f = fs.readdirSync(d); app.exe = path.join(d, f.find((x) => /\.exe$/i.test(x) && !/^(node|llamafile|uninstall)/i.test(x))); return f.join(", "); };
const size = (f) => (fs.existsSync(f) ? fs.statSync(f).size : 0);
const ime = async (kana, kanji) => {
  const s = await app.page.context().newCDPSession(app.page);
  for (let i = 1; i <= kana.length; i++) { await s.send("Input.dispatchKeyEvent", { type: "rawKeyDown", windowsVirtualKeyCode: 229, key: "Process", code: "KeyA" }); await s.send("Input.imeSetComposition", { text: kana.slice(0, i), selectionStart: i, selectionEnd: i }); await sleep(60); }
  await s.send("Input.imeSetComposition", { text: kanji, selectionStart: kanji.length, selectionEnd: kanji.length }); await sleep(80);
  await s.send("Input.dispatchKeyEvent", { type: "rawKeyDown", windowsVirtualKeyCode: 229, key: "Process", code: "Enter" });
  await s.send("Input.insertText", { text: kanji }); await sleep(150); await s.detach();
};
import { exportsLandIn } from "./docs.mjs";
const TPL = path.join("public/templates/slide", fs.readdirSync("public/templates/slide").find((f) => f.endsWith(".pptx")));
const scen = {
  async upgrade() {
    console.log(ps("(Get-CimInstance Win32_OperatingSystem).Caption; (Get-Culture).Name; [Text.Encoding]::Default.CodePage; (Get-Command msedge -ea 0).Source"));
    console.log("0.6.0:", install(OLD)); console.log("files:", setExe(), "exe:", app.exe);
    spawn(app.exe, [], { detached: true, stdio: "ignore" }).unref(); await sleep(9000); screen("old"); const nodes = procs("node.exe"); console.log("node while running:", nodes);
    await kill(); console.log("node after 0.6.0 killed:", procs("node.exe") || "none");
    console.log("0.7.0 over it:", install(NSIS)); console.log("files:", setExe());
    check("version after upgrade", ps(`(Get-ItemProperty '${uninstKey}').DisplayVersion`) === "0.7.0", ps(`(Get-ItemProperty '${uninstKey}') | select DisplayName,DisplayVersion,Publisher | Out-String`));
    check(".scft is ours", /SlideCraft/.test(ps(`cmd /c "assoc .scft & ftype" | findstr /i slidecraft; (Get-ItemProperty 'HKCU:\\Software\\Classes\\.scft').'(default)'`)), ps(`(Get-ItemProperty 'HKCU:\\Software\\Classes\\.scft').'(default)'`));
    console.log("shortcuts:", ps(`gci "$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs","$env:USERPROFILE\\Desktop" -Recurse -Filter *lide* | %{$_.FullName}`));
    console.log("file info:", ps(`(Get-Item '${app.exe}').VersionInfo | select FileDescription,ProductName,FileVersion,CompanyName | Out-String`));
  },
  async start() {
    for (const n of ["first", "second"]) { const ms = await launch(); check(`${n} start`, ms !== null, `${ms} ms`); await sleep(2500); if (n === "first") screen("start"); console.log("title:", win(`(Get-Process '${exeName().replace(/\.exe$/, "")}').MainWindowTitle`)); errs("start"); await kill(); }
  },
  async saveAndOpen() {
    await launch(); await sleep(1500); await seed(MD); screen("deck"); errs("seed");
    const f = path.join(D, "提案 第1版.scft");
    await menu(/プロジェクトを保存/); console.log("first save dialog:", await fileDialog(f)); check("project file written", size(f) > 1000, size(f)); screen("after-save");
    console.log("after save:", (await text()).slice(-200));
    const m0 = fs.statSync(f).mtimeMs; await app.page.locator("input[type=text]:visible, textarea:visible").first().click().catch(() => {}); await app.page.keyboard.type("改"); await sleep(800); await app.page.keyboard.press("Control+s"); await sleep(2500);
    check("Ctrl+S writes back without a dialog", fs.statSync(f).mtimeMs > m0 && !dialogs(), dialogs() + " " + (await text()).slice(-200)); screen("ctrl-s");
    await menu(/名前を付けて保存/); const s2 = await fileDialog(path.join(D, "別の版.scft")); check("save as suggests the file", s2.includes("提案 第1版"), s2); fs.copyFileSync(f, path.join(D, "受け取った版.scft"));
    await menu(/Markdown/); console.log("md dialog:", await fileDialog(path.join(D, "原稿.md"))); check("md", size(path.join(D, "原稿.md")) > 50);
    // warm double-click
    const n0 = procs(exeName()).split("\n").length; const t = Date.now(); ps(`Start-Process -FilePath '${path.join(D, "受け取った版.scft")}'`);
    const ok = await until(async () => (await text()).includes("受け取った版"), 15000); check("double click while running opens a tab", ok, `${Date.now() - t} ms, processes ${n0} -> ${procs(exeName()).split("\n").length}`); await sleep(800); screen("warm-open");
    const g = path.join(D, "受け取った版.scft"), g0 = fs.statSync(g).mtimeMs; await menu(/プロジェクトを保存/); await sleep(2500); check("an opened file is saved in place", fs.statSync(g).mtimeMs > g0 && !dialogs(), dialogs());
    await menu(/HTML/).catch(() => {}); await sleep(500); console.log("html dialog:", await fileDialog(path.join(D, "書き出し.html")));
    if (size(path.join(D, "書き出し.html"))) console.log("html <title>:", /<title>[^<]*/.exec(fs.readFileSync(path.join(D, "書き出し.html"), "utf8"))?.[0]);
    ps(`Start-Process -FilePath '${f}'`); await sleep(2500); console.log("same file twice:", (await text()).slice(0, 260)); errs("save");
    await kill();
    const ms = await launch(f); const o = await until(async () => (await text()).includes("現状分析"), 12000); check("double click, cold start", o, `${ms} ms`); await sleep(2500); check("still shown after 2.5 s", (await text()).includes("現状分析")); screen("cold-open"); errs("cold"); await kill();
  },
  async saveFails() {
    await launch(); await sleep(1500); await seed(MD);
    const f = path.join(D, "読み取り専用.scft"); fs.writeFileSync(f, "x"); ps(`Set-ItemProperty '${f}' IsReadOnly $true`);
    await menu(/プロジェクトを保存/); await fileDialog(f, { overwrite: true }); await sleep(1500); screen("save-readonly"); console.log("dialogs:", dialogs()); await fileDialogDone(); console.log("screen says:", (await text()).slice(-400)); errs("readonly");
    const locked = path.join(D, "開いている.scft"); fs.writeFileSync(locked, "x");
    const holder = spawn("powershell", ["-NoProfile", "-Command", `$s=[IO.File]::Open('${locked}','Open','ReadWrite','None'); Start-Sleep 90`]); await sleep(2500);
    for (const [what, ext] of [["プロジェクトを保存", "scft"], ["Markdown", "md"], ["PPTX", "pptx"]]) {
      const l = path.join(D, `開いている.${ext}`); if (ext !== "scft") { fs.writeFileSync(l, "x"); spawn("powershell", ["-NoProfile", "-Command", `$s=[IO.File]::Open('${l}','Open','ReadWrite','None'); Start-Sleep 60`]); await sleep(2500); }
      const before = await text(); await menu(new RegExp(what)); console.log(ext, await fileDialog(l, { overwrite: true })); await sleep(2000); const after = await text(); screen(`save-locked-${ext}`);
      check(`locked .${ext}: the app says so`, after !== before && /できません|失敗|failed/.test(after), after.slice(-300)); console.log("   dialogs:", dialogs()); await fileDialogDone(); errs("locked " + ext);
    }
    holder.kill(); await kill();
  },
  async exports() {
    await launch(); await sleep(1500); await seed(MD);
    for (const [re, name] of [[/PPTX/, "出力.pptx"], [/📕 PDF/, "出力.pdf"], [/PNG/, "出力.zip"]]) { const f = path.join(D, name); const t = Date.now(); await menu(re); const s = await fileDialog(f); await until(() => size(f) > 500, 20000); check(name, size(f) > 500, `${s} ${size(f)} bytes ${Date.now() - t} ms`); errs(name); }
    await kill();
  },
  async keys() {
    await launch(); await sleep(1500); await seed(MD); const p = app.page;
    for (const k of ["F5", "Control+r", "Control+p", "Control+s", "Control+f", "Control+o", "F12", "Control+Shift+i", "Alt+ArrowLeft", "F7", "Control+Equal"]) {
      ps(`(New-Object -ComObject WScript.Shell).AppActivate('SlideCraft')`); const send = { F5: "{F5}", "Control+r": "^r", "Control+p": "^p", "Control+s": "^s", "Control+f": "^f", "Control+o": "^o", F12: "{F12}", "Control+Shift+i": "^+i", "Alt+ArrowLeft": "%{LEFT}", F7: "{F7}", "Control+Equal": "^=" }[k];
      ps(`$w=New-Object -ComObject WScript.Shell; [void]$w.AppActivate('SlideCraft'); Start-Sleep -m 300; $w.SendKeys('${send}')`); await sleep(1500); screen("key-" + k.replace(/\W/g, "_"));
      const alive = await Promise.race([text().catch((e) => "ERR " + e), sleep(3000).then(() => "BLOCKED")]);
      console.log(`${k}: deck ${alive.includes("現状分析") ? "still there" : "GONE: " + alive.slice(0, 200)}; dialogs: ${dialogs().slice(0, 200)}`);
      ps(`(New-Object -ComObject WScript.Shell).SendKeys('{ESC}')`); await sleep(600);
    }
    void p; await kill();
  },
  async ime() {
    await launch(); await sleep(1500); const p = app.page;
    await btn("📝 原稿入力", { exact: true }).click(); const ed = p.locator(".cm-editor .cm-content").first(); await ed.click();
    await p.keyboard.insertText("# "); await ime("けいかく", "計画"); await p.keyboard.press("Enter"); await p.keyboard.press("Enter"); await p.keyboard.insertText("- "); await ime("ようてん", "要点"); await p.keyboard.press("Enter"); await ime("つぎ", "次");
    const got = await ed.innerText(); check("typing Japanese in the draft editor", got.replace(/\n+/g, "\n") === "# 計画\n- 要点\n- 次", JSON.stringify(got));
    await sleep(600); await btn(/スライドにする/).click(); await sleep(1200); screen("ime-form");
    const fields = p.locator("input[type=text]:visible, textarea:visible"); const n = await fields.count(); console.log("form fields:", n);
    for (let i = 0; i < n; i++) { const f = fields.nth(i); const label = await f.getAttribute("aria-label"); await f.click(); await p.keyboard.press("End"); const v0 = await f.inputValue(); await ime("ついか", "追加"); const v1 = await f.inputValue().catch(() => "GONE"); check(`form field "${label}"`, v1 === v0 + "追加", `${JSON.stringify(v0)} -> ${JSON.stringify(v1)}`); }
    await sleep(800); screen("ime-after"); errs("ime"); await kill();
  },
  async mcp() {
    await launch(); await sleep(3000); await seed(MD);
    const env = { ...process.env, Path: ps("[Environment]::GetEnvironmentVariable('Path','Machine')+';'+[Environment]::GetEnvironmentVariable('Path','User')") }; delete env.PATH;
    const c = spawn("cmd", ["/c", "slidecraft-mcp"], { env, cwd: os.homedir() }); let buf = "", err = ""; c.stdout.on("data", (d) => (buf += d)); c.stderr.on("data", (d) => (err += d));
    const rpc = async (id, method, params) => { c.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...(id ? { id } : {}), method, params }) + "\n"); return id ? until(() => buf.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { console.log("   not JSON on stdout:", l.slice(0, 200)); return {}; } }).find((m) => m.id === id), 30000) : null; };
    const t = Date.now(); const i = await rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "trial-ai", version: "1" } }); check("MCP server starts from the PATH launcher", i?.result, `${Date.now() - t} ms ${JSON.stringify(i?.result?.serverInfo)} ${err.slice(0, 300)}`);
    await rpc(0, "notifications/initialized", {}); const l = await rpc(2, "tools/list", {}); const names = l?.result?.tools?.map((x) => x.name) ?? []; console.log(names.length, "tools:", names.join(" "));
    const call = (id, name, args = {}) => rpc(id, "tools/call", { name, arguments: args });
    const pend = await call(3, "new_project", { markdown: MD }); console.log("before approval:", JSON.stringify(pend).slice(0, 400));
    await until(() => app.page.getByRole("dialog", { name: "AI クライアントの接続" }).count(), 8000); await sleep(400); screen("approval"); check("the app asks", await app.page.getByRole("dialog", { name: "AI クライアントの接続" }).count(), (await text()).slice(-300));
    await btn("許可", { exact: true }).click().catch((e) => console.log(String(e).slice(0, 200))); await sleep(1500);
    const r = await call(4, "new_project", { templateBase64: fs.readFileSync(TPL).toString("base64"), markdown: MD.replace("移行計画レビュー", "AI が作った資料") }); console.log("after approval:", JSON.stringify(r).slice(0, 500)); await sleep(1500); check("the AI's deck shows as a tab", (await text()).includes("AI が作った資料") || (await text()).includes("trial-ai"), (await text()).slice(0, 300)); screen("mcp-tab"); errs("mcp");
    const made = JSON.parse(r?.result?.content?.[0]?.text ?? "{}"); let n = 100; await exportsLandIn(ps(`[Environment]::GetFolderPath('MyDocuments')`), (name, args) => call(++n, name, { ...args, docId: made.docId ?? made.document?.docId }), check); screen("mcp-exported"); console.log("app after exports:", (await text()).slice(0, 200));
    const doc = ps(`$env:Path='${env.Path.replace(/'/g, "''")}'; cmd /c "slidecraft-mcp --doctor" | Out-String`); console.log("doctor:", doc.slice(-600));
    c.kill(); spawnSync("taskkill", ["/F", "/T", "/PID", String(c.pid)]); await kill();
  },
  async crash() {
    await launch(); await sleep(2500); await seed(MD); await sleep(6000); const lad = ps(`gci "$env:LOCALAPPDATA\\com.slidecraft.desktop" | %{$_.Name}`); console.log("data folder:", lad.replace(/\r?\n/g, ", "));
    try { await app.browser.close(); } catch { /* */ } spawnSync("taskkill", ["/F", "/IM", exeName()]); await sleep(5000); // not the tree: what a crash does
    const left = procs("node.exe").split("\n").filter((l) => /host\.cjs/.test(l)); check("no helper process left after a crash", left.length === 0, left.join(" ")); console.log("host.json left:", ps(`Test-Path "$env:LOCALAPPDATA\\com.slidecraft.desktop\\host.json"`));
    console.log("reinstall now:", install(NSIS)); const ms = await launch(); await sleep(2000); check("starts again after a crash", ms !== null, `${ms} ms`); screen("recovery-ask"); check("asks about the unsaved deck", (await text()).includes("保存していなかった資料"), (await text()).slice(-300)); await btn("資料を戻す").click().catch((e) => console.log(String(e).slice(0, 200))); await sleep(2500); check("the unsaved deck is offered again", (await text()).includes("現状分析"), (await text()).slice(0, 300)); screen("after-crash");
    // the page's own process dies
    await seed(MD).catch(() => {}); const wv = ps(`Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | ?{$_.CommandLine -match 'type=renderer'} | %{ Stop-Process -Id $_.ProcessId -Force; $_.ProcessId }`); await sleep(4000); screen("renderer-died"); console.log("renderer killed:", wv.replace(/\s+/g, " "), "app:", procs(exeName()) ? "running" : "gone"); await kill();
  },
  async long() {
    const one = (i) => [`# 第${i}章 事業の現状\n\n- 売上は前年より${i}パーセント増えた\n- 新しい顧客が増えている\n- 解約は減っている`, `# 数字 ${i}\n\n| 項目 | 今年 | 前年 |\n|---|---|---|\n| 売上 | ${i * 10} | ${i * 9} |\n| 費用 | ${i * 5} | ${i * 4} |`, `# グラフ ${i}\n\n\`\`\`diagram\ntype: xychart\nnodes: []\nxychart:\n  categories: [4月, 5月, 6月]\n  series:\n    - kind: bar\n      name: 売上\n      values: [${i}, ${i + 5}, ${i + 9}]\n\`\`\``, `# 流れ ${i}\n\n\`\`\`mermaid\nflowchart LR\n  A[申込] --> B[審査] --> C[契約]\n\`\`\``][i % 4];
    for (const N of [50, 200]) {
      await launch(); await sleep(1500); const md = Array.from({ length: N }, (_, i) => one(i)).join("\n\n---\n\n"); let t = Date.now(); await seed(md); await until(() => app.page.locator("text=第0章").count(), 60000); console.log(`${N} slides: draft -> slides ${Date.now() - t} ms`);
      const p = app.page; const lag = async (label, f) => { const s = Date.now(); await f(); await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); console.log(`   ${label}: ${Date.now() - s} ms`); };
      const field = p.locator("input[type=text]:visible, textarea:visible").first(); await field.click(); for (let i = 0; i < 3; i++) await lag("one key in the form", () => p.keyboard.type("a")); await sleep(1500);
      await lag("undo", () => btn(/元に戻す/).first().click()); console.log("   memory:", ps(`[int]((Get-Process msedgewebview2 | measure WorkingSet64 -Sum).Sum/1MB)`), "MB");
      for (const [re, name] of [[/プロジェクトを保存/, `長い${N}.scft`], [/PPTX/, `長い${N}.pptx`], [/📕 PDF/, `長い${N}.pdf`], [/PNG/, `長い${N}.zip`]]) { const f = path.join(D, name); t = Date.now(); await menu(re); const s = await until(() => dialogs(), 90000, 300); const made = Date.now() - t; if (!s) { check(name, false, `no dialog in ${made} ms: ${(await text()).slice(-250)}`); screen("long-" + N); continue; } await fileDialog(f); await until(() => size(f) > 500, 20000); check(name, size(f) > 500, `ready in ${made} ms, ${size(f)} bytes`); }
      errs("long"); await kill();
      const ms = await launch(path.join(D, `長い${N}.scft`)); await until(async () => (await text()).includes("第0章"), 60000); console.log(`   open the .scft from Explorer: ${ms} ms to the window`); await kill();
    }
  },
  async uninstall() {
    const dir = where(); const J = "C:\\テスト 太郎\\スライド"; console.log("uninstall:", ps(`$p=Start-Process '${dir}\\uninstall.exe' -ArgumentList '/S' -PassThru -Wait; $p.ExitCode`)); await sleep(5000);
    check("nothing left in the install folder", !fs.existsSync(dir), fs.existsSync(dir) ? fs.readdirSync(dir).join(", ") : ""); check("PATH entry removed", !/SlideCraft/i.test(ps("[Environment]::GetEnvironmentVariable('Path','User')")));
    console.log(".scft after uninstall:", ps(`Test-Path 'HKCU:\\Software\\Classes\\.scft'`));
    console.log("Japanese folder:", ps(`$p=Start-Process -FilePath '${NSIS}' -ArgumentList '/S','/D=${J}' -PassThru -Wait; $p.ExitCode`)); if (!fs.existsSync(J)) return check("installs into a Japanese folder", false);
    app.exe = path.join(J, fs.readdirSync(J).find((x) => /\.exe$/i.test(x) && !/^(node|llamafile|uninstall)/i.test(x))); const ms = await launch(); await sleep(3500); await seed(MD); const f = path.join(D, "日本語フォルダ.pdf"); await menu(/📕 PDF/); console.log(await fileDialog(f)); await sleep(2500); check("PDF from a Japanese folder", size(f) > 500, `${ms} ms ${size(f)}`);
    for (const cp of ["437", "932"]) console.log(`launcher, code page ${cp}:`, ps(`cmd /c "chcp ${cp} >nul & ""${J}\\slidecraft-mcp.cmd"" --doctor" | Out-String`).slice(-300)); errs("jp"); await kill();
  },
};
async function fileDialogDone() { for (let i = 0; i < 4 && dialogs(); i++) { win(`foreach($h in [W]::Top('#32770')){ [void][W]::PostMessage($h,0x10,[IntPtr]::Zero,[IntPtr]::Zero) }`); await sleep(700); } }
const only = (process.env.ONLY ?? "").split(/\s+/).filter(Boolean);
if (only.length && !only.includes("upgrade")) { console.log(install(NSIS)); setExe(); }
for (const [n, f] of Object.entries(scen)) { if (only.length && !only.includes(n)) continue; console.log(`\n== ${n}`); const t = Date.now(); try { await f(); } catch (e) { check(n + " threw", false, e.stack); screen("err-" + n); await fileDialogDone(); errs(n); try { await kill(); } catch { /* */ } } console.log(`   (${Math.round((Date.now() - t) / 1000)} s)`); }
console.log(`${results.filter(Boolean).length}/${results.length} passed; ${SHOTS}`); void attach; process.exit(0);
