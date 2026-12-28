// @vitest-environment jsdom
/** file-drop.test.tsx — ウィンドウに落としたファイル: プロジェクトは開き、.pptx はテンプレートに、画像はスライドへ。 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "../src/i18n";

const os = vi.hoisted(() => {
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  return { drop: null as null | ((e: { payload: { type: string; paths: string[] } }) => void), broken: false };
});
vi.mock("@tauri-apps/api/webview", () => ({ getCurrentWebview: () => ({ onDragDropEvent: async (f: typeof os.drop) => { os.drop = f; return () => {}; } }) }));
vi.mock("@tauri-apps/plugin-fs", () => ({ readFile: async () => { if (os.broken) throw "os error 5"; return new Uint8Array([1, 2]); } }));
import { useFileDrop } from "../src/components/useFileDrop";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const did: string[] = [];
let blocked = false;
let root: Root;
function Probe() {
  useFileDrop({
    blocked,
    openProject: async (p) => { did.push("open " + p); },
    importTemplate: async (f) => { did.push(`template ${f.name} ${f.bytes.length}`); },
    insertImage: async (u) => { did.push(u); },
    notify: (m) => { did.push("say " + m); },
  });
  return null;
}
const drop = async (...paths: string[]) => { await act(async () => { os.drop!({ payload: { type: "drop", paths } }); await new Promise((r) => setTimeout(r, 20)); }); };
const show = () => act(async () => { root.render(<Probe />); await new Promise((r) => setTimeout(r, 20)); });
beforeEach(async () => { did.length = 0; blocked = false; os.broken = false; root = createRoot(document.createElement("div")); await show(); });
afterEach(() => act(() => root.unmount()));

describe("dropping files on the window", () => {
  it("opens every project", async () => {
    await drop("C:\\資料\\a.scft", "C:\\資料\\b.SCFT");
    expect(did).toEqual(["open C:\\資料\\a.scft", "open C:\\資料\\b.SCFT"]);
  });
  it("takes a .pptx / .potx as the template and an image onto the slide", async () => {
    await drop("C:\\資料\\会社.potx");
    await drop("/Users/a/図.png");
    expect(did).toEqual(["template 会社.potx 2", "data:image/png;base64,AQI="]);
  });
  it("says so when the file is of another kind or cannot be read", async () => {
    await drop("C:\\a.xlsx");
    os.broken = true;
    await drop("C:\\a.pptx");
    expect(did[0]).toContain(".scft");
    expect(did[1]).toContain("os error 5");
  });
  it("does nothing behind the draft dialog", async () => {
    blocked = true;
    await show();
    await drop("C:\\a.scft");
    expect(did).toEqual([]);
  });
});
