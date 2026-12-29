/** template-color-panel-860.test.tsx — #860 調整の帯の配色の欄: 出す色・候補・警告（SSR で構造だけ見る。操作は e2e）。 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { renderToStaticMarkup } from "react-dom/server";
import "../src/i18n";
import TemplateColorFields from "../src/components/TemplateColorFields";
import { loadTemplate } from "../src/engine/template-loader";
import { readTemplateColors } from "../src/engine/template-colors";
import { colorChoices, type ColorInputs } from "../src/engine/template-color-check";

const PITCH = readFileSync(resolve(__dirname, "../public/templates/slide/セールスピッチ_Pitch_TemplateOnly.pptx"));
const html = async (inputs: ColorInputs) =>
  renderToStaticMarkup(<TemplateColorFields choices={colorChoices(await loadTemplate(PITCH), await readTemplateColors(PITCH))} inputs={inputs} onChange={() => {}} />);

describe("TemplateColorFields", () => {
  it("アクセントと帯の色に、元の色＋候補＋自由入力が並ぶ。最初は警告なし・元の色が選択中", async () => {
    const h = await html({});
    expect(h).toContain("アクセントの色");
    expect(h).toContain("帯・背景の色");
    expect(h).toContain("元の色（#C4461A）");
    expect(h.match(/type="color"/g)).toHaveLength(2);
    expect(h.match(/aria-pressed="true"/g)).toHaveLength(2);
    expect(h).not.toContain('role="alert"');
  });
  it("読みにくくなる色では件数・比・直すボタンを出し、途中の入力は誤りとして示す", async () => {
    const h = await html({ accent: "#FFE000", panel: "#12" });
    expect(h).toContain('role="alert"');
    expect(h).toMatch(/読みにくくなる枠が \d+ か所/);
    expect(h).toContain("読みやすい明るさに調整");
    expect(h).toContain('aria-invalid="true"');
  });
});
