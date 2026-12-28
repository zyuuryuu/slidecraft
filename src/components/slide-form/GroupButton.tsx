import { FORM_BTN } from "./form-styles";

/** `group` = the word written before a run of buttons ("Row"), so each one has a full name of its own. */
export default function GroupButton({ group, label, disabled, onClick }: { group?: string; label: string; disabled?: boolean; onClick: () => void }) {
  const name = group && `${group}: ${label}`;
  return <button type="button" disabled={disabled} title={name} aria-label={name} onClick={onClick} className={FORM_BTN}>{label}</button>;
}
