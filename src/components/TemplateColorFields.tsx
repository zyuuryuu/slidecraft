/**
 * TemplateColorFields.tsx — 「テンプレート調整」の配色の欄（#860）。テンプレの色ごとに、元の色・候補・自由入力
 * （色の選択と 16 進）を 1 列に並べる。文字が読みにくくなる色を選んだときは、その場で件数と一番低い比を示し、
 * 「読みやすい明るさに調整」で色相を保ったまま直せる。警告だけで、適用は止めない。
 */
import { useTranslation } from "react-i18next";
import { normalizeHex } from "../engine/template-colors";
import { choiceIssues, chosenColors, makeReadable, type ColorChoices, type ColorInputs } from "../engine/template-color-check";

interface Props {
  choices: ColorChoices;
  inputs: ColorInputs;
  onChange: (inputs: ColorInputs) => void;
}

export default function TemplateColorFields({ choices, inputs, onChange }: Props) {
  const { t } = useTranslation();
  const chosen = chosenColors(choices, inputs);
  const issues = choiceIssues(choices, chosen);
  const fix = () => {
    const fixed = makeReadable(choices, chosen);
    if (!fixed) return;
    const next = { ...inputs };
    for (const f of choices.fields) {
      const e = fixed.find((c) => c.from === f.from);
      if (e) next[f.key] = `#${e.to}`;
    }
    onChange(next);
  };
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 w-full">
      {choices.fields.map(({ key, from, candidates }) => {
        const label = t(`templateAdjust.color.${key}`);
        const text = inputs[key] ?? "";
        const current = normalizeHex(text) ?? from;
        const bad = text.trim() !== "" && !normalizeHex(text);
        const swatch = (hex: string, name: string) => (
          <button
            key={hex}
            type="button"
            aria-label={`${label}: ${name}`}
            aria-pressed={current === hex}
            title={name}
            onClick={() => onChange({ ...inputs, [key]: hex === from ? "" : `#${hex}` })}
            className={`w-6 h-6 rounded border ${current === hex ? "border-fg ring-2 ring-accent" : "border-edge hover:border-fg2"}`}
            style={{ backgroundColor: `#${hex}` }}
          />
        );
        return (
          <div key={key} role="group" aria-label={label} className="flex items-center gap-1.5">
            <span className="text-fg2">{label}</span>
            {swatch(from, t("templateAdjust.color.original", { hex: from }))}
            <span className="w-px h-5 bg-edge" aria-hidden />
            {candidates.map((hex) => swatch(hex, `#${hex}`))}
            <input
              type="color"
              value={`#${current.toLowerCase()}`}
              aria-label={t("templateAdjust.color.pick", { label })}
              title={t("templateAdjust.color.pick", { label })}
              onChange={(e) => onChange({ ...inputs, [key]: e.target.value.toUpperCase() })}
              className="w-8 h-7 rounded bg-canvas border border-edge cursor-pointer"
            />
            <input
              value={text}
              placeholder={`#${from}`}
              aria-label={t("templateAdjust.color.hex", { label })}
              aria-invalid={bad}
              title={bad ? t("templateAdjust.color.badHex") : undefined}
              onChange={(e) => onChange({ ...inputs, [key]: e.target.value })}
              className={`w-20 px-2 py-1 rounded bg-canvas border text-sm text-fg outline-none ${bad ? "border-danger" : "border-edge focus:border-accent"}`}
            />
          </div>
        );
      })}
      {issues.length > 0 && (
        <div role="alert" className="flex items-center gap-2 text-xs text-warn">
          <span
            title={issues.slice(0, 8).map((i) => `${i.layout} / ${i.frame}: ${i.ratio.toFixed(1)}:1`).join("\n")}
          >
            ⚠ {t("templateAdjust.color.lowContrast", { count: issues.length, ratio: issues[0].ratio.toFixed(1), min: issues[0].min })}
          </span>
          <button type="button" onClick={fix} className="px-2 py-1 rounded border border-warn text-warn hover:bg-edge">
            {t("templateAdjust.color.fix")}
          </button>
        </div>
      )}
    </div>
  );
}
