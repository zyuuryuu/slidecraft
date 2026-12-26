/**
 * AiAppAsks.tsx — ADR-0042 D2/D3: AI アプリにつないだ後に出す「頼み方」と「画面の文脈」。
 *  - AI アプリでの頼み方の例（MCP プロンプトと同じ 3 つ）。文はコピーして AI アプリに貼れる。
 *  - 今 AI アプリに伝わっている選択（#847 get_user_focus と同じ材料）。手元の資料なら伝わらないと言う。
 *  - 依頼メモ（#862）: 選んでいるスライドに AI 宛てのメモを付け、一覧で見て消す。AI は完了にできる（本文は変えない）。
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { cannedAsks, focusLine } from "./ai-hub-view";
import { isImeKey } from "./ime";
import type { AiHostLists } from "./useAiHostLists";

function CopyAsk({ text }: { text: string }) {
  const { t } = useTranslation();
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <li className="flex items-start gap-2 text-xs">
      <span className="flex-1 min-w-0 text-fg2 leading-relaxed">「{text}」</span>
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setState("copied");
          } catch {
            setState("failed");
          }
        }}
        className="shrink-0 px-2 py-0.5 rounded text-[11px] bg-field hover:bg-edge text-fg2"
      >
        {state === "copied" ? t("aiHub.copied") : state === "failed" ? t("aiHub.copyFailed") : t("aiHub.copy")}
      </button>
    </li>
  );
}

export default function AiAppAsks({ lists, hostDocId, activeSlide, selected, compact, collaborating, onShare }: {
  lists: AiHostLists;
  hostDocId: string | undefined;
  activeSlide: number;
  selected: ReadonlySet<number>;
  /** 変更の一覧が主役のとき: 頼み方は畳み、選択とメモだけを短く出す。 */
  compact?: boolean;
  /** AI が動いている（協働中）。 */
  collaborating?: boolean;
  /** #1012: 手元の資料を AI と共有する（共有できるときだけ渡る）。 */
  onShare?: () => void;
}) {
  const { t } = useTranslation();
  const [memo, setMemo] = useState("");
  // Foldable only while the change list leads (compact); otherwise the asks ARE the content.
  const [asksOpen, setAsksOpen] = useState(false);
  const focus = focusLine({ hostDocId, activeSlide, selected, collaborating });
  const open = lists.memos.filter((m) => m.status === "open");
  const resolved = lists.memos.filter((m) => m.status === "resolved");
  const add = async () => {
    if (await lists.addMemo(activeSlide, memo)) setMemo("");
  };
  return (
    <section className="space-y-3">
      <div>
        {compact ? (
          <button onClick={() => setAsksOpen((v) => !v)} aria-expanded={asksOpen} className="flex items-center gap-1 text-xs font-medium text-fg">
            <span className="text-muted">{asksOpen ? "▾" : "▸"}</span>
            {t("aiHub.asksTitle")}
          </button>
        ) : <h3 className="text-xs font-medium text-fg">{t("aiHub.asksTitle")}</h3>}
        {(!compact || asksOpen) && (
          <div className="mt-1 space-y-1">
            <ul className="space-y-1">
              {cannedAsks().map((a) => <CopyAsk key={a.prompt} text={t(a.key)} />)}
            </ul>
            <p className="text-[10px] text-dim leading-relaxed">{t("aiHub.asksHint")}</p>
          </div>
        )}
      </div>

      <p data-testid="ai-focus-line" className="text-[11px] text-muted leading-relaxed">{t(focus.key, { num: focus.num, count: focus.count })}</p>
      {onShare && (
        <button data-testid="ai-share-doc" onClick={onShare} className="px-3 py-1.5 rounded text-xs bg-accent hover:bg-accent-hi text-on-accent">
          {t("aiHub.shareDoc")}
        </button>
      )}

      {hostDocId && (
        <div className="space-y-1.5">
          <h3 className="text-xs font-medium text-fg">{t("aiHub.memosTitle", { count: open.length })}</h3>
          <div className="flex gap-1.5">
            <input
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !isImeKey(e.nativeEvent) && memo.trim()) void add();
              }}
              placeholder={t("aiHub.memoPlaceholder", { num: activeSlide + 1 })}
              className="flex-1 min-w-0 px-2 py-1 bg-field border border-edge rounded text-xs text-fg"
            />
            <button onClick={add} disabled={!memo.trim()} className="shrink-0 px-2.5 py-1 rounded text-xs bg-accent hover:bg-accent-hi disabled:bg-accent/30 text-on-accent">
              {t("aiHub.memoAdd")}
            </button>
          </div>
          {open.length + resolved.length > 0 && (
            <ul data-testid="ai-memo-list" className="space-y-0.5">
              {[...open, ...resolved].map((m) => (
                <li key={m.memoId} className="flex items-start gap-2 text-[11px]">
                  <span className="shrink-0 text-muted tabular-nums">{m.slideIndex === null ? "—" : m.slideIndex + 1}</span>
                  <span className={`flex-1 min-w-0 leading-relaxed ${m.status === "resolved" ? "text-dim" : "text-fg2"}`}>
                    {m.text}
                    {m.slideIndex === null && <span className="text-amber-300/80">{t("aiHub.memoLost", { title: m.slideTitle })}</span>}
                    {m.status === "resolved" && <span className="text-emerald-300/80">{t("aiHub.memoResolved", { note: m.resolution ?? "" })}</span>}
                  </span>
                  <button onClick={() => void lists.removeMemo(m.memoId)} title={t("aiHub.memoRemove")} className="shrink-0 text-muted hover:text-fg leading-none">
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
