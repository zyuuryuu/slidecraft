// @vitest-environment jsdom
/**
 * review-order-1096.test.tsx — #1096: "、" in a title was listed above content that vanishes from the output, and both
 * counted as the same kind of problem.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import i18n from "../src/i18n";
import ReviewBar from "../src/components/ReviewBar";
import { diagnoseDeck, type DeckIssue } from "../src/engine/deck-diagnostics";
import { byImportance, RULE_LEVEL } from "../src/engine/review-rules";
import { buildCatalog } from "../src/engine/template-catalog";
import { loadTemplate } from "../src/engine/template-loader";
import { parseMd } from "../src/engine/md-parser";

// Three columns with more text than the one body box can be divided for.
const THREE = ["あ", "い", "う"].map((t) => `<!-- col -->\n${`- ${t.repeat(20)}\n`.repeat(16)}`).join("\n");
const MD = `# 表紙\n\n---\n\n# 売上、利益、費用\n\n- ${"とても長い説明の文".repeat(5)}\n\n---\n\n# 3つの柱\n\n${THREE}`;

async function rows(issues: DeckIssue[]): Promise<string[]> {
  await i18n.changeLanguage("ja");
  const host = document.createElement("div");
  await act(async () => createRoot(host).render(<ReviewBar warnIssues={issues.filter((d) => d.level === "warn")} tipIssues={issues.filter((d) => d.level === "info")} onJump={() => {}} onFixDeterministic={() => {}} />));
  await act(async () => host.querySelector("button")!.click());
  return [...host.querySelectorAll(".truncate")].map((e) => e.textContent ?? "");
}

describe("#1096 the review list", () => {
  it("puts content that vanishes first, and 「、」 among the suggestions", async () => {
    const tpl = await loadTemplate(readFileSync(resolve(__dirname, "fixtures/templates/Dirty_Legacy43_TemplateOnly.pptx")));
    const issues = diagnoseDeck(parseMd(MD), buildCatalog(tpl), tpl.layouts);
    expect(issues.map((i) => i.id)).toEqual(expect.arrayContaining(["touten-used", "unbound-content"]));
    const list = await rows(issues);
    expect(list[0]).toContain("出力時に消えます");
    expect(list.join()).not.toContain("未束縛");
    expect(RULE_LEVEL["touten-used"]).toBe("info");
  });

  it("orders lost content, then overflow, then the rest, and keeps slide order within each", () => {
    const issue = (id: DeckIssue["id"], slideIndex: number): DeckIssue => ({ id, slideIndex, title: "", level: "warn", message: "", levers: [] });
    const given = [issue("missing-title", 0), issue("body-overflow", 1), issue("chart-data-mismatch", 2), issue(undefined, 2), issue("unbound-content", 3), issue("title-overflow", 4)];
    expect(byImportance(given).map((i) => i.slideIndex)).toEqual([2, 3, 1, 4, 0, 2]);
    expect(given[0].id).toBe("missing-title"); // the list passed in is not reordered
  });
});
