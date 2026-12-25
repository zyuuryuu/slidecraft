/**
 * tauri-dev-command-951.test.ts — #951: `npm run tauri dev` だけで協働が動く。開発版の Rust は dist/mcp/host.cjs（協働ホスト）と
 * cli.cjs（登録コマンド・接続を確認）を使うので、画面のサーバを起動する前に両方を作り直す（古い版が黙って動くのも防ぐ）。
 */
import { describe, it, expect } from "vitest";
import conf from "../src-tauri/tauri.conf.json";
import pkg from "../package.json";

describe("#951 beforeDevCommand", () => {
  const steps = conf.build.beforeDevCommand.split("&&").map((s) => s.trim());

  it("協働ホストと cli.cjs を作ってから、最後に画面のサーバを起動する", () => {
    expect(steps).toEqual(["npm run build:host", "npm run build:mcp:bundled", "npm run dev"]);
  });

  it("どの手順も package.json にある", () => {
    for (const s of steps) expect(Object.keys(pkg.scripts)).toContain(s.replace("npm run ", ""));
  });
});
