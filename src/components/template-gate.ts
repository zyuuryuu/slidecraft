/** template-gate.ts — テンプレートを今は変えられない理由（#843）。入口 2 つ（📁 ファイルの項目・プレビューの上の名前）で同じ文を使う。 */
export type TemplateGate = "shared" | "busy";

export const templateGateReason = (gate: TemplateGate) =>
  gate === "shared" ? "masterPicker.gateShared" : "masterPicker.gateBusy";
