// TRIAL ONLY: let the script run JavaScript in the page (WKWebView has no remote debugging here).
import fs from "node:fs";
const f = "src-tauri/src/lib.rs"; let s = fs.readFileSync(f, "utf8");
const rep = (a, b) => { if (!s.includes(a)) throw new Error("patch: " + a); s = s.replace(a, b); };
rep("#[cfg_attr(mobile, tauri::mobile_entry_point)]", `#[tauri::command]\nfn trial_report(text: String) { let _ = std::fs::write("/tmp/trial/out.txt", text); }\n\n#[cfg_attr(mobile, tauri::mobile_entry_point)]`);
rep("tauri::generate_handler![", "tauri::generate_handler![\n            trial_report,");
rep("file_open::queue_from_args(app.handle(), std::env::args());", `let trial = app.handle().clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(std::time::Duration::from_millis(100));
                if let Ok(js) = std::fs::read_to_string("/tmp/trial/in.js") {
                    let _ = std::fs::remove_file("/tmp/trial/in.js");
                    if let Some(w) = tauri::Manager::get_webview_window(&trial, "main") { let _ = w.eval(js); }
                }
            });
            file_open::queue_from_args(app.handle(), std::env::args());`);
fs.writeFileSync(f, s);
if (process.arch === "x64") { // Intel is not a release target: its llamafile cannot be signed. The trial does not use the local AI.
  const c = "src-tauri/tauri.bundle.conf.json", j = JSON.parse(fs.readFileSync(c, "utf8")); j.bundle.externalBin = ["binaries/node"]; fs.writeFileSync(c, JSON.stringify(j, null, 2));
}
