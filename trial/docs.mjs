// TRIAL ONLY: where the AI's exports go (PR 1210), with the bundled server alone. argv: node cli.cjs template expected-documents [user]
import { spawn } from "node:child_process"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
export const MD = "# AI が作った資料: 第2四半期（案）\n\n---\n\n# 現状分析\n\n- 月間は73パーセント\n- 応答は3.2秒\n";
const answer = (r) => { try { return JSON.parse(r.result.content[0].text); } catch { return { raw: JSON.stringify(r)?.slice(0, 400) }; } };
/** Exports twice and saves once through `call`, and looks at the files. */
export async function exportsLandIn(documents, call, check) {
  const dir = path.join(documents, "SlideCraft"); const before = new Set(fs.existsSync(dir) ? fs.readdirSync(dir) : []); let first;
  for (const [tool, ext, args] of [["export_pptx", "pptx", {}], ["export_pptx", "pptx", {}], ["export_pptx", "pptx", { filename: "提案 第1版.pptx" }], ["save_project", "scft", {}], ["export_pdf", "pdf", {}], ["export_png", "zip", {}]]) {
    const t = Date.now(), a = answer(await call(tool, args)); const f = a.file ?? ""; const ok = !!f && fs.existsSync(f) && fs.statSync(f).size > 500;
    check(`${tool} ${JSON.stringify(args)}`, ok && fs.realpathSync(path.dirname(f)) === fs.realpathSync(dir) && f.endsWith("." + ext) && !before.has(path.basename(f)) && fileURLToPath(a.path) === f, `${Date.now() - t} ms ${JSON.stringify(a).slice(0, 400)}`);
    if (!ok) continue; before.add(path.basename(f)); if (tool === "export_pptx" && !first) first = { f, bytes: fs.readFileSync(f) };
  }
  check("the first file is unchanged", first && fs.readFileSync(first.f).equals(first.bytes)); check("a number is added", [...before].some((n) => / \(2\)\.pptx$/.test(n)), [...before].join(" | "));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , cli, tpl, documents, mode] = process.argv; let bad = 0; const check = (n, ok, i = "") => { if (!ok) bad++; console.log(`${ok ? "PASS" : "FAIL"}  ${n}  ${i}`); };
  const c = spawn(process.execPath, [cli]); let buf = "", id = 0; c.stdout.on("data", (d) => (buf += d)); c.stderr.on("data", (d) => console.log("  err", String(d).trim().slice(0, 300)));
  const rpc = async (method, params) => { const n = ++id; c.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n"); for (let i = 0; i < 900; i++) { for (const l of buf.split("\n")) { try { const m = JSON.parse(l); if (m.id === n) return m; } catch { /* partial */ } } await new Promise((r) => setTimeout(r, 100)); } return null; };
  const call = (name, args) => rpc("tools/call", { name, arguments: args });
  await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "trial-ai", version: "1" } }); c.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  console.log("  new:", JSON.stringify(answer(await call("new_project", { templateBase64: fs.readFileSync(tpl).toString("base64"), markdown: MD }))).slice(0, 150));
  if (mode === "refused") { const a = answer(await call("export_pptx", {})); check("a folder that cannot be written is explained", a.ok === false && /保存先|書/.test(a.error ?? ""), JSON.stringify(a)); }
  else {
    await exportsLandIn(documents, call, check);
    fs.rmSync(path.join(documents, "SlideCraft"), { recursive: true }); const a = answer(await call("export_pptx", {})); check("the folder was deleted meanwhile", !!a.file && fs.existsSync(a.file), JSON.stringify(a));
  }
  c.kill(); process.exit(bad ? 1 : 0);
}
