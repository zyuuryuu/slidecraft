/** SplitToggle.tsx — "1 つの欄で直す" / "欄に分ける": the way out when the inputs the form chose do not suit. */
import { useTranslation } from "react-i18next";

export default function SplitToggle({ split, onSplit }: { split: boolean; onSplit: (split: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" className="text-[11px] font-normal text-muted underline hover:text-fg" onClick={() => onSplit(!split)}>
      {t(split ? "slideForm.body.whole" : "slideForm.body.split")}
    </button>
  );
}
