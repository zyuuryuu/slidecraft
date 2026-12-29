// @vitest-environment jsdom
/**
 * company-template-1084.test.tsx — 会社のテンプレートが内蔵のものに置き換わらない（#1084・#1085）。App と同じ hook をつないで動かす:
 *  - テンプレート調整の元は、開いている資料のテンプレート。キャンセルで同じオブジェクトに戻る（保存済みのまま）。
 *  - 途中でタブを替えても、調整は始めた資料だけに効く。
 *  - 読み込みに時間のかかるテンプレートは、始めた資料に入る。起動時の既定は、まだテンプレートの無い資料にだけ入る。
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "fs";
import { resolve } from "path";
import i18n from "../src/i18n";
import { parseMd } from "../src/engine/md-parser";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { useDeckController } from "../src/components/useDeckController";
import { useMasterRegistry, BUILTIN_MASTER } from "../src/components/useMasterRegistry";
import { useTemplateAdjust } from "../src/components/useTemplateAdjust";
import { loadDefaultMaster } from "../src/components/default-master";
import { isUnsaved } from "../src/components/unsaved";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const read = (p: string) => new Uint8Array(readFileSync(resolve(__dirname, p)));
const COMPANY = read("fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx");
const DEFAULT = read("../public/templates/slide/技術報告_スタンダード水色_TemplateOnly.pptx");
const BIG_TITLE = { scale: { title: 1.5 } };

let w: { c: ReturnType<typeof useDeckController>; adjust: ReturnType<typeof useTemplateAdjust>; masters: ReturnType<typeof useMasterRegistry>["masters"] };
function Wiring() {
  const c = useDeckController();
  const { masters, importMaster } = useMasterRegistry();
  const adjust = useTemplateAdjust({
    docs: c.docs, activeId: c.activeId, registerMaster: importMaster, linkMaster: c.linkMaster,
    applyAdjusted: c.applyMasterBytesAsAdjusted, restore: c.restoreTemplate,
  });
  useEffect(() => { w = { c, adjust, masters }; });
  return null;
}

let company: TemplateData;
let root: Root;
const doc = (id: string) => w.c.docs.find((d) => d.id === id)!;
/** As opening a .scft does. */
const openCompanyDeck = async () => {
  let id = "";
  await act(async () => { id = w.c.openDoc({ deck: parseMd("# 四半期報告"), templateData: company, templateName: "わが社の型", filePath: "a.scft" }); });
  return id;
};
/** Something in the tab the app starts with: an opened document takes only an empty one. */
const writeInFront = () => act(async () => w.c.setDeck(parseMd("# 書きかけ")));
const applyDefault = (c = w.c, bytes: Promise<Uint8Array> = Promise.resolve(DEFAULT), notify: (m: string) => void = () => {}) =>
  loadDefaultMaster({ getBytes: () => bytes, apply: (b) => c.applyDefaultMaster(b, BUILTIN_MASTER), notify });

beforeAll(async () => { await i18n.changeLanguage("ja"); company = await loadTemplate(COMPANY); });
beforeEach(async () => {
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Wiring />));
});
afterEach(async () => { await act(async () => root.unmount()); });

describe("#1084 テンプレート調整の元は、開いている資料のテンプレート", () => {
  it("開いた .scft を調整してキャンセルすると、開いた時と同じテンプレート・名前に戻り、保存済みのまま", async () => {
    await act(async () => void (await applyDefault()));
    const id = await openCompanyDeck();
    expect(w.c.masterId).toBeUndefined(); // 一覧のどれでもない → ✓ は付かない
    await act(() => w.adjust.start());
    expect(w.adjust.session).toMatchObject({ docId: id, sourceName: "わが社の型" });

    await act(async () => { w.adjust.preview(BIG_TITLE); });
    await act(async () => new Promise((r) => setTimeout(r, 500)));
    expect(doc(id).templateName).toBe("わが社の型（調整）");
    expect(doc(id).templateData!.themeColors).toEqual(company.themeColors); // 会社のデザインのまま
    expect(doc(id).templateData!.masterTitleStyle.fontSize).toBeGreaterThan(company.masterTitleStyle.fontSize!);

    await act(() => w.adjust.cancel());
    expect(doc(id).templateData).toBe(company);
    expect(doc(id).templateName).toBe("わが社の型");
    expect(isUnsaved(doc(id))).toBe(false);
  });

  it("適用すると一覧に登録され、その資料にだけ ✓ が付く。タブを替えると名前と ✓ も替わる", async () => {
    await act(async () => void (await applyDefault()));
    const first = w.c.activeId;
    await writeInFront();
    const id = await openCompanyDeck();
    await act(() => w.adjust.start());
    await act(async () => w.c.switchDoc(first)); // 調整中に別の資料へ
    const before = doc(first).templateData;
    await act(() => w.adjust.apply(BIG_TITLE));
    expect(doc(first).templateData).toBe(before);
    expect(w.c).toMatchObject({ templateName: BUILTIN_MASTER.name, masterId: BUILTIN_MASTER.id });
    await act(async () => w.c.switchDoc(id));
    expect(w.c.templateName).toBe("わが社の型（調整）");
    expect(w.masters.find((m) => m.id === w.c.masterId)?.name).toBe("わが社の型（調整）");
  });

  it("調整中の資料を閉じると、調整も終わる", async () => {
    const id = await openCompanyDeck();
    await act(() => w.adjust.start());
    await act(async () => w.c.closeDoc(id));
    expect(w.adjust.session).toBeNull();
  });
});

describe("#1085 あとから読み終わったテンプレートが、ほかの資料に入らない", () => {
  /** 既定の読み込みを止めておき、`meanwhile` のあとで終わらせる。 */
  const startup = async (meanwhile: () => Promise<unknown>, bytes = DEFAULT) => {
    let release: (b: Uint8Array) => void = () => {};
    const notes: string[] = [];
    const loading = applyDefault(w.c, new Promise((r) => { release = r; }), (m) => notes.push(m));
    await meanwhile();
    await act(async () => { release(bytes); await loading; });
    return notes;
  };

  it("その間に .scft を開いても、開いた資料は自分のテンプレートのまま。既定は、まだテンプレートの無い空の資料に入る", async () => {
    const blank = w.c.activeId;
    let id = "";
    await startup(async () => {
      await act(async () => w.c.handleNewDoc()); // ＋ before the default is ready; the .scft takes that tab
      id = await openCompanyDeck();
    });
    expect(w.c.docs.map((d) => d.id)).toEqual([blank, id]);
    expect(doc(id).templateData).toBe(company);
    expect(doc(id).templateName).toBe("わが社の型");
    expect(doc(blank)).toMatchObject({ templateName: BUILTIN_MASTER.name, masterId: BUILTIN_MASTER.id });
    expect(doc(blank).templateData).not.toBeNull();
  });

  it("その間に .pptx / .potx を取り込んでも、取り込んだほうが残る", async () => {
    await startup(() => act(async () => void (await w.c.applyMasterBytes(COMPANY, "わが社の型.potx"))));
    expect(w.c.templateName).toBe("わが社の型");
    expect(w.c.templateData!.themeColors).toEqual(company.themeColors);
  });

  it("既定が使えないときは知らせる（#117）。すでにテンプレートのある資料のプレビューは消さない", async () => {
    const bad = new Uint8Array([1, 2, 3]);
    const id = w.c.activeId;
    const notes = await startup(() => act(async () => void (await w.c.applyMasterBytes(COMPANY, "わが社の型.pptx"))), bad);
    expect(notes).toHaveLength(1);
    expect(doc(id).parseError).toBeNull();
  });

  it("取り込みの途中で別の資料に替えても、始めた資料に入る", async () => {
    const id = w.c.activeId;
    await writeInFront();
    const importing = w.c.applyMasterBytes(DEFAULT, "技術報告.pptx");
    const other = await openCompanyDeck();
    await act(async () => void (await importing));
    expect(doc(id).templateName).toBe("技術報告");
    expect(doc(other).templateData).toBe(company);
  });
});
