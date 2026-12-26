/**
 * AiChangeList.tsx — ADR-0042 D2 の 3 つ目の顔「AI が作業した後」: AI の変更を作業ごとに一覧にし、差分を見て、1 件
 * （または作業ぶん）ずつ戻す。戻すのはホストの revert_ai_change（D4・そのスライドだけを戻し、後の変更は残す）。
 * 後から変えられたスライドは戻せない理由を出し、ボタンを押せなくする（黙って上書きしない）。
 * 「AI の変更に追随」はこの一覧の上に置く（ADR-0042 D2-3）。
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import DiffView from "./DiffView";
import { actorNames, changeSummaryKey, groupChangeBatches, type HubChange } from "./ai-hub-view";
import type { AiHostLists } from "./useAiHostLists";

const timeOf = (iso: string, lang: string) => new Date(iso).toLocaleTimeString(lang === "ja" ? "ja-JP" : "en-US", { hour: "2-digit", minute: "2-digit" });
const smallBtn = "px-2 py-0.5 rounded text-[11px] bg-field hover:bg-edge text-fg2 disabled:opacity-40 disabled:hover:bg-field";

function useSlideLabel(): (c: HubChange) => string {
  const { t } = useTranslation();
  return (c) => {
    const s = c.slides[0];
    if (!s) return "";
    return t("aiHub.slideRef", { num: s.index === null ? "—" : String(s.index + 1), title: s.title || t("aiHub.untitled") });
  };
}

function ChangeRow({ c, lists, onJump }: { c: HubChange; lists: AiHostLists; onJump?: (index: number) => void }) {
  const { t } = useTranslation();
  const slideLabel = useSlideLabel();
  const [open, setOpen] = useState(false);
  const [diff, setDiff] = useState<Array<{ beforeMd: string; afterMd: string }> | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && !diff) {
      try {
        setDiff(await lists.detail(c.changeId));
      } catch (e) {
        setFailed(e instanceof Error ? e.message : String(e));
      }
    }
  };
  const revert = async () => {
    const r = await lists.revert({ changeId: c.changeId });
    setFailed(r.ok ? null : t(`aiHub.revertFailed.${r.reason === "changed-later" ? "changedLater" : "other"}`, { reason: r.reason }));
  };
  const idx = c.slides[0]?.index;
  return (
    <li data-testid="ai-change-row" className="py-1">
      <div className="flex items-center gap-2 text-xs">
        <button onClick={toggle} aria-expanded={open} className="text-muted hover:text-fg w-4 shrink-0" title={t("aiHub.showDiff")}>
          {open ? "▾" : "▸"}
        </button>
        <button
          onClick={() => typeof idx === "number" && onJump?.(idx)}
          disabled={typeof idx !== "number"}
          className={`flex-1 min-w-0 truncate text-left ${c.status === "applied" ? "text-fg2" : "text-dim line-through"} hover:text-fg`}
        >
          {t(changeSummaryKey(c), { slide: slideLabel(c) })}
        </button>
        {c.status === "reverted" && <span className="text-[10px] text-dim shrink-0">{t("aiHub.status.reverted")}</span>}
        {c.status === "changed-later" && <span className="text-[10px] text-amber-300/80 shrink-0" title={t("aiHub.status.changedLaterHint")}>{t("aiHub.status.changedLater")}</span>}
        {c.status === "applied" && (
          <button onClick={revert} disabled={!c.canRevert} className={smallBtn}>
            {t("aiHub.revert")}
          </button>
        )}
      </div>
      {failed && <p role="alert" className="ml-6 mt-0.5 text-[10px] text-amber-300/80">{failed}</p>}
      {open && diff && (
        <div className="ml-6 mt-1 space-y-1">
          {diff.map((d, i) => (
            <div key={i} className="h-40 flex flex-col border border-edge rounded overflow-hidden">
              <DiffView before={d.beforeMd} after={d.afterMd} fill />
            </div>
          ))}
        </div>
      )}
    </li>
  );
}

export default function AiChangeList({ lists, followAi, onFollowAiChange, onJump }: {
  lists: AiHostLists;
  followAi?: boolean;
  onFollowAiChange?: (v: boolean) => void;
  onJump?: (index: number) => void;
}) {
  const { t, i18n } = useTranslation();
  const batches = groupChangeBatches(lists.changes);
  const nameOf = actorNames(lists.changes.flatMap((c) => (c.by ? [c.by] : [])));
  const [batchError, setBatchError] = useState<string | null>(null);
  return (
    <section data-testid="ai-change-list" className="space-y-2">
      <div className="flex items-center gap-2">
        <h3 className="text-xs font-medium text-fg">{t("aiHub.changesTitle")}</h3>
        <div className="flex-1" />
        {onFollowAiChange && (
          <label className="flex items-center gap-1 text-[11px] text-muted cursor-pointer">
            <input type="checkbox" checked={!!followAi} onChange={(e) => onFollowAiChange(e.target.checked)} />
            {t("aiHub.followAi")}
          </label>
        )}
      </div>
      <p className="text-[11px] text-muted leading-relaxed">{t("aiHub.changesHint")}</p>
      {batchError && <p role="alert" className="text-[11px] text-amber-300/80">{batchError}</p>}
      <ol className="space-y-2">
        {batches.map((b) => (
          <li key={b.batchId} className="rounded border border-edge bg-canvas px-2 py-1.5">
            <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-muted">
              <span>{t("aiHub.batchTitle", { time: timeOf(b.startedAt, i18n.language), count: b.changes.length })}</span>
              {b.by && <span data-testid="ai-change-by" className="min-w-0 truncate text-fg2">{nameOf(b.by)}</span>}
              <button
                disabled={!b.canRevertAll}
                onClick={async () => {
                  const r = await lists.revert({ batchId: b.batchId });
                  setBatchError(r.ok ? null : t(`aiHub.revertFailed.${r.reason === "changed-later" ? "changedLater" : "other"}`, { reason: r.reason }));
                }}
                className={`ml-auto whitespace-nowrap ${smallBtn}`}
              >
                {t("aiHub.revertBatch")}
              </button>
            </div>
            <ul className="divide-y divide-edge/60">
              {b.changes.map((c) => <ChangeRow key={c.changeId} c={c} lists={lists} onJump={onJump} />)}
            </ul>
          </li>
        ))}
      </ol>
    </section>
  );
}
