/**
 * ConnectProgress.tsx — #988: つなぐ窓の上に出す 3 つの手順（登録 → 話しかける → 許可）。登録しただけではつながらないことと、
 * 今どこにいるかを示す。どの段かの判断は connect-view.ts の connectStep。
 */
import { useTranslation } from "react-i18next";
import { CONNECT_STEPS, type ConnectStep } from "./connect-view";

export default function ConnectProgress({ current }: { current: ConnectStep }) {
  const { t } = useTranslation();
  const at = CONNECT_STEPS.indexOf(current);
  return (
    <ol data-testid="connect-steps" aria-label={t("connectTargets.steps.label")} className="mt-3 flex items-center gap-2 text-xs">
      {CONNECT_STEPS.map((s, i) => (
        <li key={s} aria-current={i === at ? "step" : undefined} className={`flex items-center gap-1.5 ${i === at ? "text-fg font-medium" : "text-muted"}`}>
          {i > 0 && <span aria-hidden="true" className="w-5 mr-0.5 border-t border-edge2" />}
          <span className={`shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-[11px] ${i === at ? "border-2 border-accent" : i < at ? "text-ok" : "border border-edge2"}`}>
            {i < at ? "✓" : i + 1}
          </span>
          {t(`connectTargets.steps.${s}`)}
          {i < at && <span className="sr-only">{t("connectTargets.steps.done")}</span>}
        </li>
      ))}
    </ol>
  );
}
