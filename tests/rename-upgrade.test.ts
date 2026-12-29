// ADR-0055 — SlideCraft was renamed to Alledito in 0.7.0. Installing over 0.6.0 (or a 0.7.0 test build) must
// replace it: one app, the same settings, and AI apps that registered `slidecraft-mcp` or a path into the old
// folder keep working. The installers themselves run only on their own OS (the results are in the PR); this
// file pins the values that make it work, and that no visible text falls back to the former name.
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p: string) => readFileSync(join(root, p), "utf8").replace(/\r\n/g, "\n");
const json = (p: string) => JSON.parse(read(p));
const base = json("src-tauri/tauri.conf.json");
const windows = json("src-tauri/tauri.windows.conf.json");
const { bundle } = json("src-tauri/tauri.bundle.conf.json");

/** UUID v5 (RFC 9562): what Tauri derives a default upgradeCode with. */
function uuidV5(namespace: string, name: string): string {
  const hash = createHash("sha1").update(Buffer.from(namespace.replace(/-/g, ""), "hex")).update(name).digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  return hash.toString("hex").slice(0, 32).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}
const NAMESPACE_DNS = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";

describe("what must never change with the name", () => {
  it("the identifier: settings, templates and the key store live under it", () => {
    expect(base.identifier).toBe("com.slidecraft.desktop");
  });

  it("the file type: extension and MIME type of saved documents", () => {
    expect(base.bundle.fileAssociations[0].ext).toEqual(["scft"]);
    expect(base.bundle.fileAssociations[0].mimeType).toBe("application/x-slidecraft");
  });
});

describe("Windows .exe", () => {
  const nsh = read("src-tauri/windows/slidecraft-mcp-path.nsh");
  const macro = (name: string) => nsh.slice(nsh.indexOf(`!macro ${name}`), nsh.indexOf("!macroend", nsh.indexOf(`!macro ${name}`)));

  it("keeps the registry name of the file type, so a .scft the user tied to the app still opens", () => {
    const [mine] = windows.bundle.fileAssociations;
    expect(mine.name).toBe("SlideCraft Project");
    // Everything else is the same as the shared entry (a merge patch replaces the whole array).
    expect({ ...mine, name: "" }).toEqual({ ...base.bundle.fileAssociations[0], name: "" });
  });

  it("the hooks speak of the names Tauri derives from productName and publisher", () => {
    expect(nsh).toContain(`"$LOCALAPPDATA\\${base.productName}"`);
    expect(nsh).toContain(`Uninstall\\${base.productName}"`);
  });

  it("installs into the former folder in every mode: before the first page, and before the copy when silent", () => {
    expect(nsh).toMatch(/^!define MUI_CUSTOMFUNCTION_GUIINIT SlidecraftFormerGuiInit$/m);
    expect(nsh).toMatch(/Function SlidecraftFormerGuiInit\n\s*!insertmacro SLIDECRAFT_FORMER_USE_DIR\nFunctionEnd/);
    expect(macro("NSIS_HOOK_PREINSTALL")).toMatch(
      /\$\{If\} \$\{Silent\}[^\n]*\n\s*!insertmacro SLIDECRAFT_FORMER_USE_DIR\n\s*SetOutPath \$INSTDIR/,
    );
  });

  it("removes the former entry only when its folder is the one just installed into", () => {
    const cleanUp = macro("SLIDECRAFT_FORMER_CLEAN_UP");
    const guard = cleanUp.indexOf("${AndIf} $R8 == $INSTDIR");
    expect(guard).toBeGreaterThan(0);
    expect(cleanUp.indexOf("DeleteRegKey")).toBeGreaterThan(guard);
    expect(macro("NSIS_HOOK_POSTINSTALL")).toContain("!insertmacro SLIDECRAFT_FORMER_CLEAN_UP");
  });

  it("ships slidecraft-mcp.cmd, which hands over to alledito-mcp.cmd", () => {
    expect(bundle.resources["../scripts/slidecraft-mcp.cmd"]).toBe("slidecraft-mcp.cmd");
    expect(read("scripts/slidecraft-mcp.cmd").trimEnd().split("\n").at(-1)).toBe('"%~dp0alledito-mcp.cmd" %*');
  });
});

describe("Windows .msi", () => {
  it("has the upgradeCode SlideCraft's MSI had, so Windows Installer replaces that version", () => {
    // 0.6.0's MSI says {A2F8312A-7B76-5978-9A81-1569213814A5} (read from the released file).
    expect(bundle.windows.wix.upgradeCode).toBe("a2f8312a-7b76-5978-9a81-1569213814a5");
    expect(uuidV5(NAMESPACE_DNS, "SlideCraft.exe.app.x64")).toBe(bundle.windows.wix.upgradeCode);
  });

  it("stays in the former folder and removes the former shortcuts", () => {
    const wxs = read("src-tauri/windows/slidecraft-mcp-path.wxs");
    expect(wxs).toMatch(/<SetProperty Id="INSTALLDIR" Value="\[SLIDECRAFTFORMERDIR\]"[^>]*>NOT INSTALLDIR AND SLIDECRAFTFORMERDIR</);
    expect([...wxs.matchAll(/<RemoveFile [^>]*Name="([^"]+)"/g)].map((m) => m[1])).toEqual([
      "SlideCraft.lnk", "SlideCraft.lnk", "Uninstall SlideCraft.lnk",
    ]);
  });
});

describe("Linux packages", () => {
  it("replace the package slide-craft (the name Tauri gave SlideCraft's .deb / .rpm)", () => {
    const { deb, rpm } = bundle.linux;
    for (const list of [deb.provides, deb.conflicts, deb.replaces, rpm.provides, rpm.conflicts, rpm.obsoletes])
      expect(list).toEqual(["slide-craft"]);
  });

  it("install the launcher under both names", () => {
    for (const kind of ["deb", "rpm", "appimage"]) {
      const { files } = bundle.linux[kind];
      expect(files["/usr/bin/slidecraft-mcp"]).toBe(files["/usr/bin/alledito-mcp"]);
    }
  });
});

describe("the former name does not come back in what people read", () => {
  /** Every string value of a JSON tree. */
  const strings = (v: unknown): string[] =>
    typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(strings) : [];

  it.each(["src/i18n/locales/ja.json", "src/i18n/locales/en.json"])("%s", (file) => {
    const { connectTargets, ...rest } = json(file);
    // These two say what the button does to an entry the app wrote under its former name.
    const { doRename, whereFileRename, ...others } = connectTargets;
    expect([doRename, whereFileRename].join()).toContain("slidecraft");
    expect(strings([rest, others]).filter((s) => /slidecraft/i.test(s))).toEqual([]);
  });

  it("window title, page title, installer name and publisher", () => {
    expect(base.productName).toBe("Alledito");
    expect(base.app.windows[0].title).toBe("Alledito");
    expect(read("index.html")).toContain("<title>Alledito</title>");
    expect(base.bundle.publisher).toBe("The Alledito Authors");
  });
});
