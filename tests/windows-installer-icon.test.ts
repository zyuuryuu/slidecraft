// The Windows setup.exe and uninstall.exe carry the app icon. Without `installerIcon` Tauri leaves NSIS's own
// generic disc icon on them (v0.6.0 shipped that way), so the download did not look like SlideCraft.
// Also pins the shell notification: Tauri's template registers `.scft` and replaces the .exe without telling
// Explorer, which can then keep showing the icon of the previous version.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

describe("Windows installer icon", () => {
  const nsis = (
    JSON.parse(readFileSync(join(root, "src-tauri/tauri.bundle.conf.json"), "utf8")) as {
      bundle: { windows: { nsis: { installerIcon?: string; uninstallerIcon?: string } } };
    }
  ).bundle.windows.nsis;
  const app = JSON.parse(readFileSync(join(root, "src-tauri/tauri.conf.json"), "utf8")) as {
    bundle: { icon: string[] };
  };

  it("setup.exe and uninstall.exe use the same .ico as the app", () => {
    const ico = app.bundle.icon.filter((p) => p.endsWith(".ico"));
    expect(ico).toEqual(["icons/icon.ico"]);
    expect(nsis.installerIcon).toBe(ico[0]);
    expect(nsis.uninstallerIcon).toBe(ico[0]);
  });

  it("the post-install hook tells Explorer to refresh icons and file types", () => {
    const hook = readFileSync(join(root, "src-tauri/windows/slidecraft-mcp-path.nsh"), "utf8");
    const post = hook.slice(hook.indexOf("!macro NSIS_HOOK_POSTINSTALL"), hook.indexOf("!macro NSIS_HOOK_PREUNINSTALL"));
    // SHCNE_ASSOCCHANGED (0x08000000) with SHCNF_IDLIST (0) and no items.
    expect(post).toContain("System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'");
  });
});
