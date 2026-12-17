// #800 B5: mermaid 12 needs a WebKit 17.4-level WebView (ES2024). On macOS that WebKit ships as
// Safari 17.4, which Apple offers for macOS Monterey (12) and later — so the app's macOS floor is 12.0
// (Tauri's default would be 10.13). The bundle setting, the Homebrew cask and the install guide must
// state the same floor, otherwise one of them lets users install a build that cannot draw diagrams.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("macOS minimum system version (#800 B5)", () => {
  it("tauri.conf.json sets bundle.macOS.minimumSystemVersion to 12.0", () => {
    const conf = JSON.parse(read("src-tauri/tauri.conf.json")) as {
      bundle: { macOS?: { minimumSystemVersion?: string } };
    };
    expect(conf.bundle.macOS?.minimumSystemVersion).toBe("12.0");
  });

  it("the release-only overlay does not override the floor", () => {
    const overlay = JSON.parse(read("src-tauri/tauri.bundle.conf.json")) as {
      bundle: { macOS?: { minimumSystemVersion?: string } };
    };
    expect(overlay.bundle.macOS?.minimumSystemVersion).toBeUndefined();
  });

  it("the Homebrew cask refuses macOS older than Monterey", () => {
    expect(read("packaging/homebrew/Casks/slidecraft.rb")).toMatch(
      /^\s*depends_on macos: ">= :monterey"$/m,
    );
  });

  it("the install guide (ja / en) states macOS 12 and Safari 17.4", () => {
    const ja = read("docs/guide/installation.md");
    expect(ja).toContain("macOS 12（Monterey）以降");
    expect(ja).toContain("Safari 17.4 以上");
    const en = read("docs/en/guide/installation.md");
    expect(en).toContain("macOS 12 (Monterey) or later");
    expect(en).toContain("Safari 17.4 or later");
  });
});
