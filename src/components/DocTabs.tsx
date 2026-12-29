/**
 * DocTabs — the open documents, as tabs. Always there, also for a single document: it says which one is open, that an AI
 * shares it, and where a second one would go (＋). Click a tab to bring it to the front; × closes it, and closing the last
 * one leaves a new empty document (useDocumentStore). Only that empty one has no ×: there is nothing to close.
 */
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { isBlank, type DocState } from "./useDocumentStore";
import { docLocked, type TabMark } from "./collab-tab-lock";
import { tabTitle } from "./tab-title";

interface Props {
  docs: DocState[];
  activeId: string;
  onSwitch: (id: string) => void;
  onClose: (id: string) => void;
  onNew: () => void;
  /** host docId → what the AI side says about it (#1011) */
  marks?: ReadonlyMap<string, TabMark>;
}

export default function DocTabs({ docs, activeId, onSwitch, onClose, onNew, marks }: Props) {
  const { t } = useTranslation();
  const front = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void front.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" }); // a Promise in newer browsers: not to be returned
  }, [activeId, docs.length]);
  return (
    <nav aria-label={t("docTabs.label")} data-testid="doc-tabs" className="flex items-stretch bg-panel border-b border-edge">
      <div className="flex items-stretch min-w-0 overflow-x-auto">
        {docs.map((d) => {
          const active = d.id === activeId;
          const shared = docLocked(d);
          const mark = d.hostDocId ? marks?.get(d.hostDocId) : undefined;
          const news = !active && !!mark?.unseen;
          const name = tabTitle(d);
          const notes = [mark?.users.length ? t("shareAi.usedBy", { names: mark.users.join(t("collabPanel.clientSeparator")) }) : null, news ? t("docTabs.unseen") : null].filter(Boolean);
          return (
            <div
              key={d.id}
              ref={active ? front : undefined}
              data-doc-tab
              className={`flex items-center shrink-0 pr-1 text-xs border-r border-edge max-w-[240px] ${
                active ? "bg-canvas text-fg" : "text-muted hover:bg-canvas hover:text-fg2"
              }`}
            >
              <button
                type="button"
                onClick={() => onSwitch(d.id)}
                aria-current={active ? "true" : undefined}
                title={[name, ...notes].join("\n")}
                className="flex items-center gap-1.5 min-w-0 pl-3 pr-1.5 py-1.5"
              >
                {news && <span role="img" aria-label={t("docTabs.unseen")} className="w-1.5 h-1.5 shrink-0 rounded-full bg-ok" />}
                <span className="truncate">{name}</span>
                {shared && <span className="shrink-0 px-1 rounded border border-ok/50 text-[11px] text-ok">{t("docTabs.shared")}</span>}
              </button>
              {!(docs.length === 1 && isBlank(d)) && (
                <button
                  type="button"
                  onClick={() => onClose(d.id)}
                  aria-label={t("docTabs.closeNamed", { name })}
                  aria-disabled={shared || undefined /* a click still says why (useCollabTabs) */}
                  title={shared ? t("docTabs.closeShared") : t("docTabs.close")}
                  className={`shrink-0 text-sm leading-none rounded text-muted ${shared ? "opacity-50 cursor-default" : "hover:bg-edge hover:text-fg"}`}
                >
                  ×
                </button>
              )}
            </div>
          );
        })}
      </div>
      <button type="button" onClick={onNew} title={t("docTabs.new")} aria-label={t("docTabs.new")} className="shrink-0 px-2 text-sm leading-none text-muted hover:bg-canvas hover:text-fg">
        ＋
      </button>
    </nav>
  );
}
