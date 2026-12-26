/**
 * connect-view-979.test.ts — #978／#979: つなぐ窓の純粋な判断。
 *  1. どの接続先・どちらの Claude を選んだ状態で出すか（この PC にあるもの・登録済みのもの・前に選んだもの）。
 *  2. 確認に出すコマンドは、OS ごとに引用した全文。
 *  3. 登録の結果: 成功は null、失敗はどれも理由がある（黙って終わらない）。
 *  4. ✨ AI の形（つなぐ窓／右の列／下のパネル）と、つながった瞬間の見分け。
 *  5. 背景をぼかさない環境（OS の設定・Linux の WebView・GPU を使わない描画）。
 *  6. ブラウザ版では何も調べず、何も実行しない。失敗の文言は ja / en がそろう。
 */
import { describe, it, expect } from "vitest";
import { bundledCommand, commandLines, connectStep, defaultClaudeApp, defaultTarget, planFor, registerFailure, shortPath } from "../src/components/connect-view";
import { hubShape, newlyAllowed, type HubFace } from "../src/components/ai-hub-view";
import { isPlainBackdrop } from "../src/components/plain-backdrop";
import { lookupAiApps, type AiApp, type AiAppPlan } from "../src/ipc/ai-apps";
import ja from "../src/i18n/locales/ja.json";
import en from "../src/i18n/locales/en.json";

const plan = (app: AiApp, found = true, registered: AiAppPlan["registered"] = "no"): AiAppPlan =>
  ({ app, found, registered, restart: false, bundled: false, action: { kind: "file", path: "/x", entry: {} } });

describe("既定の接続先", () => {
  it("Claude: Code を先に見る。Desktop だけがある、または Desktop だけが登録済みなら Desktop", () => {
    expect(defaultClaudeApp([])).toBe("code");
    expect(defaultClaudeApp([plan("claudeCode"), plan("claudeDesktop")])).toBe("code");
    expect(defaultClaudeApp([plan("claudeCode", false), plan("claudeDesktop")])).toBe("desktop");
    expect(defaultClaudeApp([plan("claudeCode"), plan("claudeDesktop", true, "same")])).toBe("desktop");
    expect(defaultClaudeApp([plan("claudeCode", true, "same"), plan("claudeDesktop", true, "same")])).toBe("code");
    expect(defaultClaudeApp([plan("claudeCode", false), plan("claudeDesktop", false)])).toBe("code");
  });

  it("Claude Code がデスクトップアプリの中にしか無ければ Desktop（両方に効く）。Code だけが登録済みなら Code（#1005）", () => {
    const bundled = { ...plan("claudeCode"), bundled: true };
    expect(defaultClaudeApp([bundled, plan("claudeDesktop")])).toBe("desktop");
    expect(defaultClaudeApp([bundled, plan("claudeDesktop", true, "same")])).toBe("desktop");
    expect(defaultClaudeApp([{ ...bundled, registered: "same" }, plan("claudeDesktop")])).toBe("code");
  });

  it("前に選んだものがこの PC にあればそれ、無ければ見つかった最初の 1 つ、何も無ければ前に選んだもの", () => {
    const plans = [plan("claudeCode", false), plan("claudeDesktop", false), plan("copilot", false), plan("vscode"), plan("cursor")];
    expect(defaultTarget(plans, "cursor")).toBe("cursor");
    expect(defaultTarget(plans, "claude")).toBe("vscode");
    expect(defaultTarget([], "copilot")).toBe("copilot");
  });

  it("planFor: 調べ終わる前・ブラウザ・失敗では null", () => {
    expect(planFor(null, "cursor")).toBeNull();
    expect(planFor({ kind: "browser" }, "cursor")).toBeNull();
    expect(planFor({ kind: "error", error: "x" }, "cursor")).toBeNull();
    expect(planFor({ kind: "resolved", plans: [plan("cursor")] }, "cursor")?.app).toBe("cursor");
  });
});

describe("つなぐ 3 つの手順（#988）", () => {
  it("未登録 → 登録、登録済み → 話しかける、許可待ち → 許可（登録の状態によらず）", () => {
    expect(connectStep({ registered: false, pendingApprovals: 0 })).toBe("register");
    expect(connectStep({ registered: true, pendingApprovals: 0 })).toBe("ask");
    expect(connectStep({ registered: true, pendingApprovals: 1 })).toBe("approve");
    expect(connectStep({ registered: false, pendingApprovals: 2 })).toBe("approve");
  });
});

describe("確認に出す内容", () => {
  const step = ["mcp", "add", "--scope", "user", "slidecraft", "--", "C:\\Program Files\\SlideCraft\\node.exe", "C:\\x\\cli.cjs"];

  it("コマンドは実際の場所と引数の全文。引用は要るものだけ", () => {
    expect(commandLines("windows", { kind: "command", program: "C:\\Users\\a b\\npm\\claude.cmd", steps: [step], writes: "" })).toEqual([
      '"C:\\Users\\a b\\npm\\claude.cmd" mcp add --scope user slidecraft -- "C:\\Program Files\\SlideCraft\\node.exe" C:\\x\\cli.cjs',
    ]);
  });

  it("前の登録を消してから足すときは 2 行とも出す", () => {
    expect(commandLines("macos", { kind: "command", program: "/opt/homebrew/bin/claude", steps: [["mcp", "remove", "slidecraft"], ["mcp", "add", "slidecraft"]], writes: "" }))
      .toEqual(["/opt/homebrew/bin/claude mcp remove slidecraft", "/opt/homebrew/bin/claude mcp add slidecraft"]);
  });

  it("手で貼るコマンドは、claude コマンドの無い PC だけ実際の場所つき（#1005）", () => {
    const action = { kind: "command" as const, program: "C:\\c\\2.1.74\\claude.exe", steps: [["mcp", "add", "slidecraft"]], writes: "" };
    expect(bundledCommand("windows", { ...plan("claudeCode"), action, bundled: true })).toBe("C:\\c\\2.1.74\\claude.exe mcp add slidecraft");
    expect(bundledCommand("windows", { ...plan("claudeCode"), action })).toBeNull();
    expect(bundledCommand("windows", null)).toBeNull();
  });

  it("パスはホームフォルダだけを ~ に縮める", () => {
    expect(shortPath("/Users/a/.claude.json")).toBe("~/.claude.json");
    expect(shortPath("/home/a/.copilot/mcp-config.json")).toBe("~/.copilot/mcp-config.json");
    expect(shortPath("C:\\Users\\山田\\.cursor\\mcp.json")).toBe("~\\.cursor\\mcp.json");
    expect(shortPath("/etc/x")).toBe("/etc/x");
  });
});

describe("登録の結果", () => {
  const ran = { kind: "ran" as const, program: "claude", args: [], exitCode: 0, stdout: "", stderr: "", timedOut: false };

  it("書けた・終了コード 0 → 成功", () => {
    expect(registerFailure(ran)).toBeNull();
    expect(registerFailure({ kind: "written", path: "/x", backup: null })).toBeNull();
  });

  it("失敗はどれも理由と、あればコマンドの出力を持つ", () => {
    expect(registerFailure({ ...ran, exitCode: 1, stderr: "already exists\n", stdout: "out" })).toEqual({ key: "ranFailed", params: { code: "1" }, output: "already exists\nout" });
    expect(registerFailure({ ...ran, exitCode: null })).toMatchObject({ key: "ranFailed", params: { code: "—" } });
    expect(registerFailure({ ...ran, timedOut: true })).toMatchObject({ key: "timedOut" });
    expect(registerFailure({ kind: "spawnFailed", program: "x", args: [], error: "denied" })).toMatchObject({ key: "spawnFailed", params: { error: "denied" } });
    expect(registerFailure({ kind: "writeFailed", path: "/Users/a/.cursor/mcp.json", error: "EACCES" })).toMatchObject({ key: "writeFailed", params: { path: "~/.cursor/mcp.json", error: "EACCES" } });
    expect(registerFailure({ kind: "manual", reason: "unreadable", path: "/x", detail: "line 3" })).toMatchObject({ key: "unreadable", params: { error: "line 3" } });
    expect(registerFailure({ kind: "error", error: "boom" })).toMatchObject({ key: "ipcError", params: { error: "boom" } });
  });

  it("理由の文言は ja / en にそろい、埋め込む値の名前も同じ", () => {
    const keys = (["ranFailed", "timedOut", "spawnFailed", "writeFailed", "notFound", "unreadable", "ipcError"] as const);
    const ph = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort();
    expect(Object.keys(ja.connectTargets.failure).sort()).toEqual([...keys].sort());
    for (const k of keys) expect(ph(en.connectTargets.failure[k]), k).toEqual(ph(ja.connectTargets.failure[k]));
  });

  it("ブラウザ版では調べない", async () => {
    expect(await lookupAiApps()).toEqual({ kind: "browser" });
  });
});

describe("✨ AI の形", () => {
  const shape = (face: HubFace, o: Partial<Parameters<typeof hubShape>[0]> = {}) => hubShape({ open: true, face, decided: true, noAppOpen: false, setupOpen: false, ...o });

  it("つなぐ前は窓、つないだ後は右の列、AI アプリなしは下のパネル", () => {
    expect(shape("connect")).toBe("drawer");
    expect(shape("unavailable")).toBe("drawer");
    expect(shape("ready")).toBe("column");
    expect(shape("changes")).toBe("column");
    expect(shape("connect", { noAppOpen: true })).toBe("inApp");
    expect(shape("ready", { setupOpen: true })).toBe("drawer");
    expect(shape("connect", { open: false })).toBe("closed");
  });

  it("許可を読み終えるまでは窓を出さない（起動直後のちらつき防止）", () => {
    expect(shape("connect", { decided: false })).toBe("column");
  });

  it("つながった瞬間＝読み終えた後に増えた許可だけ", () => {
    const g = [{ key: "a", name: "Claude Code" }, { key: "b", name: "Cursor" }];
    expect(newlyAllowed(null, g)).toBeNull();
    expect(newlyAllowed(new Set(["a", "b"]), g)).toBeNull();
    expect(newlyAllowed(new Set(["a"]), g)).toBe("Cursor");
  });
});

describe("背景のぼかしを外す環境", () => {
  const e = { reducedTransparency: false, linuxWebview: false, renderer: "ANGLE (Apple, Apple M2)" };
  it("ふつうはぼかす", () => expect(isPlainBackdrop(e)).toBe(false));
  it.each([
    ["OS の「透明度を下げる」", { reducedTransparency: true }],
    ["Linux の WebView（WSLg を含む）", { linuxWebview: true }],
    ["SwiftShader", { renderer: "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)" }],
    ["Windows の基本描画", { renderer: "ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)" }],
  ])("%s", (_, over) => expect(isPlainBackdrop({ ...e, ...over })).toBe(true));
});

