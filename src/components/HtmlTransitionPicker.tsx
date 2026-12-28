/**
 * HtmlTransitionPicker — the HTML export's slide-transition choice, as one compact segmented row placed right
 * under 🌐 HTML inside the File menu (#650). It used to be a hover flyout (File ▾ → 🌐 HTML ▸ → transition =
 * 3 levels), over the UX budget's nesting ≤ 2 (docs/design/ux-principles.md §3). Stateless: the File menu owns
 * the chosen value and exports with it.
 */
import { useTranslation } from "react-i18next";
import type { Transition } from "../engine/html-shell";
import MenuChoiceRow from "./MenuChoiceRow";
import { HTML_TRANSITIONS } from "./html-transitions";

interface Props {
  value: Transition;
  onChange: (v: Transition) => void;
  /** Nothing to export → the choice is inert too. */
  disabled?: boolean;
}

export default function HtmlTransitionPicker({ value, onChange, disabled }: Props) {
  const { t } = useTranslation();
  return (
    <MenuChoiceRow label={t("toolbar.transition")} group={t("toolbar.transitionGroup")} value={value} onChange={onChange} disabled={disabled}
      options={HTML_TRANSITIONS.map(({ v, labelKey }) => ({ v, label: t(labelKey) }))} />
  );
}
