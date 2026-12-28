/**
 * DocTabs — the multi-document tab strip. Appears ONLY when more than one project is
 * open, so the common single-document case keeps zero chrome (simpler-UI north star).
 * The untouched tab the app starts with is not shown beside an opened file; closing that file goes back to it.
 * Click a tab to switch the active document; × closes it (the last one never closes).
 */
import { useTranslation } from "react-i18next";
import { isBlank, type DocState } from "./useDocumentStore";
import type { TabMark } from "./collab-tab-lock";
import { tabTitle } from "./tab-title";

interface Props {
  docs: DocState[];
  activeId: string;
  onSwitch: (id: string) => void;
  onClose: (id: string) => void;
  /** host docId → what the AI side says about it (#1011) */
  marks?: ReadonlyMap<string, TabMark>;
}

export default function DocTabs({ docs, activeId, onSwitch, onClose, marks }: Props) {
  const { t } = useTranslation();
  if (docs.length <= 1) return null;
  return (
    <div className="flex items-stretch bg-panel border-b border-edge overflow-x-auto">
      {docs.filter((d) => d.id === activeId || !isBlank(d)).map((d) => {
        const active = d.id === activeId;
        const mark = d.hostDocId ? marks?.get(d.hostDocId) : undefined;
        const news = !active && !!mark?.unseen;
        const notes = [mark?.users.length ? t("shareAi.usedBy", { names: mark.users.join(t("collabPanel.clientSeparator")) }) : null, news ? t("docTabs.unseen") : null].filter(Boolean);
        return (
          <div
            key={d.id}
            onClick={() => onSwitch(d.id)}
            title={[tabTitle(d), ...notes].join("\n")}
            className={`group flex items-center gap-1.5 px-3 py-1.5 text-xs cursor-pointer border-r border-edge max-w-[200px] ${
              active ? "bg-canvas text-fg" : "text-muted hover:bg-canvas hover:text-fg2"
            }`}
          >
            {news && <span role="img" aria-label={t("docTabs.unseen")} className="w-1.5 h-1.5 shrink-0 rounded-full bg-emerald-400" />}
            <span className="truncate">{tabTitle(d)}</span>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onClose(d.id);
              }}
              title={t("docTabs.close")}
              className="opacity-0 group-hover:opacity-100 text-faint hover:text-fg px-1 leading-none rounded"
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
}
