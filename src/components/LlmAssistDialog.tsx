/**
 * LlmAssistDialog.tsx — 「AIで生成」を原稿入力の上に重ねて開く入れ子のダイアログ（#832）。
 * InitializeModal の子として描くこと: Base UI は React の親子で入れ子を判定し、Esc とフォーカスを手前の 1 枚だけに渡す。
 * 閉じると中身は外れるので、書きかけの依頼文はここで持つ（次に開いたときも残る・以前と同じ）。keepMounted は使わない:
 * 先に body へ入った Portal は、後から開く原稿入力より DOM で前になり、また裏に隠れる。
 */
import { useRef, useState, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import LlmAssist from "./LlmAssist";
import { EMPTY_LLM_FORM } from "./llm-assist-form";

export default function LlmAssistDialog(props: ComponentProps<typeof LlmAssist>) {
  const { t } = useTranslation();
  const form = useState(EMPTY_LLM_FORM);
  const popupRef = useRef<HTMLDivElement>(null);
  return (
    <Dialog open={props.isOpen} onOpenChange={(open) => { if (!open) props.onClose(); }} disablePointerDismissal>
      <DialogContent
        showCloseButton={false}
        ref={popupRef}
        initialFocus={() => popupRef.current?.querySelector("textarea") ?? true}
        aria-label={t("llmAssist.title")}
        className="block w-[800px] max-w-[calc(100%-2rem)] sm:max-w-[calc(100%-2rem)] p-0 gap-0 rounded-lg ring-0 bg-canvas"
      >
        <LlmAssist {...props} form={form} />
      </DialogContent>
    </Dialog>
  );
}
