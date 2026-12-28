/** adjust-inputs.ts — what the user has set in the テンプレート調整 band (TemplateAdjustPanel). */
import type { FontScope, SizeClass } from "../engine/template-adjust";
import type { ColorInputs } from "../engine/template-color-check";

export interface AdjustInputs {
  heading: string;
  body: string;
  scope: FontScope;
  pct: Record<SizeClass, number>;
  colors: ColorInputs;
}

export const NO_INPUTS: AdjustInputs = { heading: "", body: "", scope: "theme+inline", pct: { title: 100, body: 100, other: 100 }, colors: {} };
