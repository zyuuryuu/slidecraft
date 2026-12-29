/** SplitToggle.tsx — "1 つの欄で編集" / "項目ごとに編集": the way out when the inputs that 担当・期限 lines get do not suit. */
import { useTranslation } from "react-i18next";

export default function SplitToggle({ split, onSplit }: { split: boolean; onSplit: (split: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" className="text-[11px] font-normal text-muted underline hover:text-fg" onClick={() => onSplit(!split)}>
      {t(split ? "slideForm.body.whole" : "slideForm.body.split")}
    </button>
  );
}
