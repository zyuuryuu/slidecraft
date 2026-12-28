/**
 * TemplateDialog.tsx — #843: テンプレートの操作（選ぶ・取り込む・加工する・新規）を 1 つのダイアログに置く。
 * 開く場所は 2 つ: 📁 ファイル →「🎨 テンプレート…」と、プレビューの上のテンプレート名（TemplateName）。
 * 中身は MasterMenu（原稿入力の 🎨 メニューと同じもの）。項目を押すと、メニューと同じく閉じてから実行する。
 */
import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { TemplateData } from "../engine/template-loader";
import type { AugmentPlan } from "../engine/layout-augment-plan";
import { BarMenuHost } from "./bar-menu-host";
import { MasterMenu, type MasterMenuProps } from "./MasterMenu";
import { planTemplateAugmentation } from "./augment-offer";

interface TemplateDialogProps extends Omit<MasterMenuProps, "augment"> {
  open: boolean;
  onClose: () => void;
  /** テンプレートを強化（#568）。元にする今のテンプレートは `template`。 */
  onAugment: (plan: AugmentPlan) => void;
  template: TemplateData | null;
}

export default function TemplateDialog({ open, onClose, onAugment, template, ...menu }: TemplateDialogProps) {
  const { t } = useTranslation();
  const popupRef = useRef<HTMLDivElement>(null);
  // Planned only while open: the plan builds the template's catalog.
  const plan = useMemo(() => (open && template ? planTemplateAugmentation(template) : null), [open, template]);
  const host = useMemo(() => ({ close: onClose }), [onClose]);
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent ref={popupRef} initialFocus={popupRef} className="gap-2 sm:max-w-md max-h-[90vh] overflow-y-auto">
        <DialogTitle className="px-2.5 pr-8">🎨 {t("masterPicker.dialogTitle")}</DialogTitle>
        <BarMenuHost value={host}>
          <div><MasterMenu {...menu} augment={{ plan, onAugment }} /></div>
        </BarMenuHost>
      </DialogContent>
    </Dialog>
  );
}
