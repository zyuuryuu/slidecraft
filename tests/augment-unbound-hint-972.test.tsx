// @vitest-environment jsdom
/**
 * augment-unbound-hint-972.test.tsx — #972: 枠が足りずに消える内容が「テンプレートを強化」で入るとき、消えるという警告が
 * その直し方を案内する。案内したら実際の強化で消えなくなり、案内しないなら強化しても消える（計画と実際の一致・R8）。
 */
import { describe, it, expect, vi, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { drawnSlide } from "../src/engine/group-draw";
import { autoSelectLayout, findLayout, loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { augmentAndVerify } from "../src/engine/layout-augment";
import { ALL_AUGMENT_STRUCTURES } from "../src/engine/layout-augment-structures";
import { augmentCapabilityNote } from "../src/engine/layout-augment-plan";
import { nextStepHints } from "../src/mcp/next-steps";
import { parseMd } from "../src/engine/md-parser";
import i18n from "../src/i18n";
import ReviewBar from "../src/components/ReviewBar";

const DIR = resolve(__dirname, "fixtures/templates");
const FILES = ["技術報告_スタンダード水色_旧手作り_全レイアウト見本.pptx", "lrk-slides-velis_CC0.pptx", "Dirty_AllBody_TemplateOnly.pptx", "Dirty_Grouped_TemplateOnly.pptx", "Dirty_Legacy43_TemplateOnly.pptx", "Midnight_Executive_30_Template.pptx", "配布資料_公文書高密度_旧手作り_TemplateOnly.pptx"];
const cells = (kind: string, n: number) => Array.from({ length: n }, (_, i) => `<!-- ${kind} -->\n### 項目${i + 1}\n- **${i + 1}0%**\n- 補足`).join("\n\n");
const longCols = Array.from({ length: 3 }, (_, i) => `<!-- col -->\n### 項目${i + 1}\n${"- 1 列には入りきらない長さの説明の文\n".repeat(40)}`).join("\n");
const CASES: [string, string][] = [["kpi", 3], ["kpi", 4], ["kpi", 5], ["step", 3], ["step", 4], ["card", 3], ["card", 4], ["compare", 2], ["col", 3]].map(([k, n]) => [`${k}×${n}`, cells(k as string, n as number)]);
const deckOf = (body: string) => parseMd(`# 表紙\n\n---\n\n# 数字\n\n${body}\n\n---\n\n# 次\n\n- a`);
const pinned = (name: string, body: string) => parseMd(`# 表紙\n\n---\n\n<!-- slide: ${name} -->\n# 数字\n\n${body}\n\n---\n\n# 次\n\n- a`);
const lost = (tpl: TemplateData, body: string) => diagnoseDeck(deckOf(body), buildCatalog(tpl), tpl.layouts).filter((d) => d.slideIndex === 1 && d.id === "unbound-content");

const loaded = new Map<string, { before: TemplateData; after: TemplateData | undefined }>();
beforeAll(async () => {
  for (const f of FILES) {
    const bytes = readFileSync(resolve(DIR, f));
    const r = await augmentAndVerify(bytes, { structures: ALL_AUGMENT_STRUCTURES });
    loaded.set(f, { before: await loadTemplate(bytes), after: r.applied ? await loadTemplate(r.bytes) : undefined });
  }
}, 60_000);

describe("#972 案内と、実際に強化した結果の一致", () => {
  it.each(FILES.flatMap((f) => CASES.map(([name, md]) => [f, name, md] as const)))("%s: %s", (f, _name, md) => {
    const { before, after } = loaded.get(f)!;
    const issues = lost(before, md);
    if (issues.length === 0) return;
    const hinted = issues[0].levers.includes("augment");
    expect(issues[0].message.includes("テンプレートを強化")).toBe(hinted);
    expect(hinted).toBe(!!after && lost(after, md).length === 0);
  });

  it("列 3 つは、複数列の無い社外テンプレでも本文の枠を分けて置く。分けても入らない量のときだけ案内される（空振りの照合にしない）", () => {
    const { before } = loaded.get("Dirty_Legacy43_TemplateOnly.pptx")!;
    expect(lost(before, cells("col", 3))).toEqual([]);
    expect(lost(before, longCols).map((d) => d.levers)).toEqual([["augment"]]);
  });

  it.each(["kpi", "step", "card"])("%s 3 つは、同じテンプレで図形として描かれるので消えず、案内も要らない（#1109）", (kind) => {
    const { before } = loaded.get("Dirty_Legacy43_TemplateOnly.pptx")!;
    const slide = deckOf(cells(kind, 3)).slides[1];
    const drawn = drawnSlide(slide, findLayout(before, autoSelectLayout(slide, 1, 3, buildCatalog(before))));
    for (const n of [1, 2, 3]) expect(drawn.code?.content).toContain(`項目${n}`);
    expect(lost(before, cells(kind, 3))).toEqual([]);
  });

  it("レイアウトを名指ししたスライドは、強化しても選び直されないので案内しない", () => {
    const f = FILES[0];
    const tpl = loaded.get(f)!.before;
    const content = buildCatalog(tpl).find((e) => e.role === "content" && e.bodyCount === 1)!;
    const issues = diagnoseDeck(pinned(content.name, longCols), buildCatalog(tpl), tpl.layouts).filter((d) => d.id === "unbound-content");
    expect(issues).toHaveLength(1);
    expect(issues[0].levers).toEqual([]);
  });
});

describe("#972 案内の届け先", () => {
  const issue = { slideIndex: 1, title: "数字", level: "warn" as const, message: "消えます", levers: ["augment" as const], id: "unbound-content" as const };

  it("MCP の hints は augment_template を 1 回だけ出す", () => {
    expect(nextStepHints([issue, { ...issue, slideIndex: 2 }])).toEqual([{ slideIndex: 1, tool: "augment_template", reason: "消えます" }]);
  });

  it("能力サマリは足せる構造を告げ、強化後は何も足さない", () => {
    const { before, after } = loaded.get(FILES[0])!;
    expect(augmentCapabilityNote(buildCatalog(before), before.layouts)).toContain("augment_template");
    expect(augmentCapabilityNote(buildCatalog(after!), after!.layouts)).toBe("");
  });

  it("GUI: 警告の横のボタンで強化を実行でき、使えないときは出ない", async () => {
    await i18n.changeLanguage("ja");
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const onAugment = vi.fn();
    const host = document.createElement("div");
    const root = createRoot(host);
    const show = (cb?: () => void) => act(() => root.render(<ReviewBar warnIssues={[issue]} tipIssues={[]} onJump={() => {}} onFixDeterministic={() => {}} onAugment={cb} />));
    const open = () => act(() => host.querySelector("button")!.click());
    const button = () => [...host.querySelectorAll("button")].find((b) => b.textContent === "テンプレートを強化");
    show(onAugment);
    open();
    act(() => button()!.click());
    expect(onAugment).toHaveBeenCalledOnce();
    show();
    open();
    expect(host.textContent).toContain("消えます");
    expect(button()).toBeUndefined();
    act(() => root.unmount());
  });
});
