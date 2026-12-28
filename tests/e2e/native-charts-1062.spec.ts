/**
 * native-charts-1062.spec.ts — e2e (#1062): the File menu offers the chart form only for a deck with a chart, and the
 * exported .pptx then holds a PowerPoint chart (default: shapes, no chart part).
 */
import { test, expect } from "@playwright/test";
import { readFileSync } from "fs";
import JSZip from "jszip";
import { seedDeck } from "./_seed";

const CHART = "# 売上\n\n```diagram\ntype: xychart\nnodes: []\nxychart:\n  style: stacked\n  labels: true\n  categories: [2024, 2025]\n  series:\n    - { kind: bar, name: 国内, values: [70, 72] }\n    - { kind: bar, name: 海外, values: [42, 56] }\n```\n";

test.describe("PPTX export: chart form picked in the File menu (#1062)", () => {
  test("a deck with a chart exports shapes by default and a PowerPoint chart when asked", async ({ page }) => {
    await page.goto("/");
    await seedDeck(page, CHART);
    await page.waitForTimeout(1500);
    const chartParts = async (pick?: string) => {
      await page.getByRole("button", { name: /📁 ファイル/ }).click();
      const group = page.getByRole("group", { name: "PPTX のグラフの形式" });
      if (pick) await group.getByRole("button", { name: pick }).click();
      await expect(group.getByRole("button", { name: pick ?? "図形" })).toHaveAttribute("aria-pressed", "true");
      const download = page.waitForEvent("download", { timeout: 25000 });
      await page.getByRole("menuitem", { name: /PPTX/ }).click();
      const zip = await JSZip.loadAsync(readFileSync(await (await download).path()));
      return Object.keys(zip.files).filter((f) => /^ppt\/charts\/chart\d+\.xml$/.test(f));
    };
    expect(await chartParts()).toEqual([]);
    expect(await chartParts("編集できるグラフ")).toHaveLength(1);
  });

  test("a deck without a chart shows no such choice", async ({ page }) => {
    await page.goto("/");
    await seedDeck(page, "# 見出し\n\n- 本文\n");
    await page.waitForTimeout(1500);
    await page.getByRole("button", { name: /📁 ファイル/ }).click();
    await expect(page.getByRole("menuitem", { name: /PPTX/ })).toBeVisible();
    await expect(page.getByRole("group", { name: "PPTX のグラフの形式" })).toHaveCount(0);
  });
});
