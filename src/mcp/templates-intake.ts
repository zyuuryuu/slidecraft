/**
 * templates-intake.ts — a template on its way into a project over MCP: refuse one that is broken inside (pptx-intact.ts),
 * and tell the AI how to go on. The usual cause is base64 written out by the AI with a wrong character.
 */
import { assertIntactPptx, DamagedPptxError } from "../engine/pptx-intact";
import { GuardError } from "./guard-errors";

export async function assertTemplateIntact(bytes: Uint8Array): Promise<void> {
  try {
    await assertIntactPptx(bytes);
  } catch (e) {
    if (!(e instanceof DamagedPptxError)) throw e;
    throw new GuardError(
      `テンプレートの .pptx が壊れているか、PowerPoint の形式ではありません（${e.part ?? "ファイル全体"}）。base64 を書き写したときは、元のファイルから渡し直してください。` +
        "利用者に Alledito の画面で取り込んでもらえば、書き写さずに list_templates → use_template で使えます。",
      "template-damaged",
    );
  }
}
