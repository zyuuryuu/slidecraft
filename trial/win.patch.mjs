// TRIAL ONLY: open the debugging port (the environment variable is not honoured on the runner). The first part is wry's default.
import fs from "node:fs";
const f = "src-tauri/tauri.conf.json", c = JSON.parse(fs.readFileSync(f, "utf8"));
c.app.windows[0].additionalBrowserArgs = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port=9222";
fs.writeFileSync(f, JSON.stringify(c, null, 2));
