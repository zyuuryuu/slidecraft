// @vitest-environment jsdom
/** doc-tabs.test.tsx — 起動時の空の資料は、ファイルを開いたあとのタブに出さない。 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import "../src/i18n";
import DocTabs from "../src/components/DocTabs";
import { makeDoc, type DocState } from "../src/components/useDocumentStore";
import { parseMd } from "../src/engine/md-parser";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const tabs = async (docs: DocState[], activeId: string): Promise<string[]> => {
  const box = document.createElement("div");
  const root = createRoot(box);
  await act(async () => root.render(<DocTabs docs={docs} activeId={activeId} onSwitch={() => {}} onClose={() => {}} />));
  const names = [...box.querySelectorAll(".truncate")].map((e) => e.textContent!);
  await act(async () => root.unmount());
  return names;
};
const file = makeDoc({ id: "f", title: "提案", history: { past: [], present: parseMd("# 提案"), future: [], lastTs: 0 } });

it("the untouched tab the app starts with is not shown beside an opened file", async () => {
  const blank = makeDoc({ id: "a", title: "無題" });
  expect(await tabs([blank, file], "f")).toEqual(["提案"]); // still there, so the file can be closed
  expect(await tabs([blank, file], "a")).toEqual(["無題", "提案"]);
});
it("a tab with a draft in it stays", async () => {
  expect(await tabs([makeDoc({ id: "a", title: "無題", mdText: "# a" }), file], "f")).toEqual(["無題", "提案"]);
});
