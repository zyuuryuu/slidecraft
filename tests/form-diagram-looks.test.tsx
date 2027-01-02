// @vitest-environment jsdom
/** The slide form offers a figure's direction, the colours of its boxes and the heads of its arrows, as the Markdown does. */
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import i18n from "../src/i18n";
import SlideEditor from "../src/components/SlideEditor";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { loadYaml } from "../src/engine/yaml-io";
import { readBoxLooks, readDirection, setBoxLook, setDirection } from "../src/engine/diagram-look-edit";
import type { SlideIR } from "../src/engine/slide-schema";

const YAML = "# 受付の流れ\ntype: flowchart\ndirection: LR  # 横\nnodes:\n  - { id: a, label: 受付 }\n  - { id: b, label: 審査, style: { fill: \"#112233\" } }\nedges:\n  - { from: a, to: b }\n";

describe("diagram-look-edit", () => {
  it("the direction changes in place: comments and everything else stay", () => {
    expect(setDirection(YAML, "diagram", "TB")).toBe(YAML.replace("direction: LR", "direction: TB"));
    expect(setDirection(YAML, "diagram", "LR")).toBe(YAML);
    expect(setDirection(YAML.replace(/direction.*\n/, ""), "diagram", "LR")).toContain("type: flowchart\ndirection: LR\n");
    const json = JSON.stringify(loadYaml(YAML));
    expect(readDirection(setDirection(json, "diagram", "BT"), "diagram")).toBe("BT");
    expect(() => JSON.parse(setDirection(json, "diagram", "BT"))).not.toThrow();
  });
  it("Mermaid: the header, below a title and comments", () => {
    const m = "---\ntitle: 流れ\n---\n%% メモ LR\nflowchart LR\n  A --> B";
    expect(readDirection(m, "mermaid")).toBe("LR");
    expect(setDirection(m, "mermaid", "TB")).toBe(m.replace("flowchart LR", "flowchart TD"));
  });
  it("a chart or a sequence has no direction to choose", () => {
    expect(readDirection("type: pie\nnodes: []\nedges: []", "diagram")).toBeNull();
    expect(readDirection("sequenceDiagram\n A->>B: x", "mermaid")).toBeNull();
  });
  it("a box's colours, and back to the template's", () => {
    const red = setBoxLook(YAML, 0, { fill: "#AA0000" });
    expect(readBoxLooks(red)!.map((b) => b.look.fill)).toEqual(["#AA0000", "#112233"]);
    expect(loadYaml(setBoxLook(red, 0, { fill: undefined }))).toEqual(loadYaml(YAML));
  });
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
beforeAll(async () => { await i18n.changeLanguage("ja"); });
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  document.body.innerHTML = "";
});
async function open(md: string) {
  const first = parseMd(md).slides[0];
  let now: SlideIR = first;
  function Host() {
    const [slide, setSlide] = useState(first);
    now = slide;
    return <SlideEditor slide={slide} layout={undefined} onChange={setSlide} />;
  }
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root!.render(<Host />));
  return { spec: () => loadYaml(now.diagram!.yaml) as { direction: string; nodes: { style?: object }[]; edges: { style?: object }[] }, md: () => serializeMd({ slides: [now] }), before: serializeMd({ slides: [first] }) };
}
const labelled = <T extends HTMLElement>(text: string, tag: string) => [...document.querySelectorAll("label")].find((l) => l.textContent?.startsWith(text))!.querySelector<T>(tag)!;
const unfold = (title: string) => act(async () => [...document.querySelectorAll<HTMLElement>("button[aria-expanded]")].find((b) => b.textContent?.startsWith(title))!.click());
const pick = (el: HTMLInputElement | HTMLSelectElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
  el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
});

describe("the form", () => {
  const MD = "# 流れ\n\n```mermaid\nflowchart LR\n  A[受付] --> B[審査]\n  style B fill:#f96\n```";
  it("direction, box colours and arrowheads; untouched, nothing changes", async () => {
    const f = await open(MD);
    await unfold("箱の書式");
    await unfold("線の書式");
    expect(f.md()).toBe(f.before);
    await pick(labelled<HTMLSelectElement>("図の向き", "select"), "TB");
    await pick(labelled<HTMLInputElement>("塗り", "input"), "#aa0000");
    await act(async () => labelled<HTMLInputElement>("矢じり", "input").click());
    expect(f.spec()).toMatchObject({ direction: "TB", nodes: [{ style: { fill: "#AA0000" } }, { style: { fill: "#FF9966" } }], edges: [{ style: { arrow: false } }] });
    await act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent === "自動に戻す")!.click());
    expect(f.spec().nodes[0].style).toBeUndefined();
    await act(async () => labelled<HTMLInputElement>("矢じり", "input").click());
    expect(f.spec().edges[0].style).toEqual({});
  });
  it("a sequence has neither direction nor arrowheads to choose", async () => {
    await open("# 流れ\n\n```mermaid\nsequenceDiagram\n  A->>B: 依頼\n```");
    expect(document.body.textContent).not.toContain("図の向き");
    await unfold("線の書式");
    expect(document.body.textContent).not.toContain("矢じり:");
    expect([...document.querySelectorAll("label")].some((l) => l.textContent === "矢じり")).toBe(false);
  });
});
