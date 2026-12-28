/**
 * TemplateName.tsx — #843: プレビューの見出しの右に出す、今のテンプレートの名前。押すとテンプレートのダイアログが開く
 * （📁 ファイル →「🎨 テンプレート…」と同じもの）。見出しの幅が足りないときは前置き「テンプレート：」を落とし、
 * 次に名前を省略する。読み上げの名前は aria-label なので、幅によらず変わらない。
 */
import { useTranslation } from "react-i18next";
import BarTip from "./BarTip";
import { templateGateReason, type TemplateGate } from "./template-gate";

export default function TemplateName({ name, gate, onOpen }: { name: string; gate?: TemplateGate; onOpen: () => void }) {
  const { t } = useTranslation();
  return (
    <BarTip label={gate ? t(templateGateReason(gate)) : t("masterPicker.buttonTitle")} shrink>
      <button
        type="button"
        onClick={onOpen}
        disabled={!!gate}
        aria-label={t("masterPicker.buttonLabel", { name })}
        className="-my-1 flex h-6 min-w-0 items-center gap-1 rounded px-1.5 text-fg2 enabled:hover:bg-edge focus-visible:ring-2 focus-visible:ring-ring outline-hidden"
      >
        <span className="shrink-0">🎨</span>
        <span className="shrink-0 @max-[400px]/preview:hidden">{t("masterPicker.buttonPrefix")}</span>
        <span className="min-w-0 truncate">{name}</span>
      </button>
    </BarTip>
  );
}
