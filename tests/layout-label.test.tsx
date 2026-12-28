// @vitest-environment jsdom
/** layout-label.test.tsx — the screens call the bundled layouts by plain names (#649 follow-up); every other layout keeps its own. */
import { describe, it, expect, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readdirSync, readFileSync } from "fs";
import { join, resolve } from "path";
import JSZip from "jszip";
import i18n from "../src/i18n";
import { useLayoutLabel } from "../src/components/layout-label";
import { readLayoutName } from "../src/engine/layout-name";
import { BUILTIN_LAYOUTS } from "../src/engine/template-layout-library";

const Label = ({ name }: { name: string }) => <>{useLayoutLabel()(name)}</>;
const labelOf = (name: string) => renderToStaticMarkup(<Label name={name} />);
afterEach(() => i18n.changeLanguage("ja"));

const DIR = resolve(__dirname, "../public/templates/slide");
async function bundledNames(): Promise<string[]> {
  const names = new Set(BUILTIN_LAYOUTS.map((l) => l.name));
  for (const f of readdirSync(DIR).filter((x) => x.endsWith(".pptx"))) {
    const zip = await JSZip.loadAsync(readFileSync(join(DIR, f)));
    for (const p of Object.keys(zip.files).filter((x) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(x))) {
      const name = (await zip.file(p)!.async("string")).match(/<p:cSld name="([^"]*)"/)?.[1];
      if (name) names.add(readLayoutName(name));
    }
  }
  return [...names];
}

describe("layout names on screen", () => {
  it.each(["ja", "en"])("%s: every bundled layout has a plain name, and no two share one", async (lang) => {
    const names = await bundledNames();
    expect(names.length).toBeGreaterThan(30);
    await i18n.changeLanguage(lang);
    const labels = names.map(labelOf);
    expect(names.filter((n, i) => labels[i] === n)).toEqual([]);
    expect(new Set(labels).size).toBe(names.length);
  });
  it("a company template's layout keeps its own name", () => {
    for (const name of ["タイトル スライド", "Title and Content", "2 Column: Text", "layoutName", "Title.1Title"]) expect(labelOf(name)).toBe(name);
  });
});
