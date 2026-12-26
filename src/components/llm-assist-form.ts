/** llm-assist-form.ts — 「AIで生成」ダイアログの入力内容の型と初期値。 */
import type { DiagramTypeChoice } from "./useAiGeneration";

/** What the user has filled in. LlmAssistDialog holds it, because closing the dialog unmounts this component (#832). */
export interface LlmAssistForm {
  mode: "slides" | "diagram"; // whole-deck or diagram generation (not single-slide)
  /** Stage 1 of the two-stage design: "auto" lets the AI route; a concrete type sends only that shape's prompt
   *  (Stage 2). Ignored for slide-deck generation. */
  diagramType: DiagramTypeChoice;
  userRequest: string;
  showManual: boolean; // the manual copy/paste fallback
  prompt: string;
}
export const EMPTY_LLM_FORM: LlmAssistForm = { mode: "slides", diagramType: "auto", userRequest: "", showManual: false, prompt: "" };
