/**
 * AiHub.tsx — ADR-0042 D2: ✨ AI パネル。タブ（アシスト／協働）とタブの中のタブをやめた 1 枚で、利用者の AI アプリが主役。
 * 上が「AI アプリ」の欄で、接続の状態で顔が変わる（ai-hub-view.ts の hubFace）:
 *  1. 未接続 → 接続先を選んで主ボタン 1 つで登録（#823 の CollabPanel／ConnectTargetPicker をそのまま使う）。
 *  2. 接続済みで待機 → AI アプリでの頼み方・伝わっている選択・依頼メモ（AiAppAsks）。
 *  3. AI が作業した後 → 変更の一覧（AiChangeList・1 件ずつ戻す）。
 * 下に畳んで「AI アプリなしで使う」＝アプリ内 AI（AiPanel・children）。新しい機能はアプリ内 AI に足さない（D1）。
 * 上部バーのボタン数は変えない（ADR-0039 の UX 予算）。高さはドラッグで変えられる（以前のドックと同じ記憶キー）。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import CollabPanel from "./CollabPanel";
import AiChangeList from "./AiChangeList";
import AiAppAsks from "./AiAppAsks";
import { hubFace } from "./ai-hub-view";
import { useAiHostLists } from "./useAiHostLists";
import type { useCollab } from "./useCollab";

const HEIGHT_KEY = "slidecraft_aipanel_h";
const NOAPP_KEY = "slidecraft_ai_noapp_open";
const readFlag = (k: string): boolean | null => {
  try {
    const v = localStorage.getItem(k);
    return v === null ? null : v === "1";
  } catch {
    return null;
  }
};

export interface AiHubProps {
  onClose: () => void;
  collab: ReturnType<typeof useCollab>;
  follow: { enabled: boolean; setEnabled: (v: boolean) => void };
  pendingApprovals: number;
  /** The host doc the active tab mirrors (undefined = a local tab). */
  hostDocId: string | undefined;
  activeSlide: number;
  selected: ReadonlySet<number>;
  /** Re-read the host lists when this changes (the app's deck — host edits land in it). */
  refreshKey: unknown;
  onJump: (index: number) => void;
  /** Changes when something asks for the in-app AI (ReviewBar「✨直す」・AI 接続設定) → open its fold. */
  assistKey?: string;
  /** The in-app AI (AiPanel). */
  children: ReactNode;
}

export default function AiHub({ onClose, collab, follow, pendingApprovals, hostDocId, activeSlide, selected, refreshKey, onJump, assistKey, children }: AiHubProps) {
  const { t } = useTranslation();
  const lists = useAiHostLists(collab.callHost, hostDocId, collab.status === "connected", refreshKey);
  const face = hubFace({ available: collab.available, aiConnected: !!collab.aiActive, everAllowed: (collab.grants?.length ?? 0) > 0, changes: lists.changes });
  const [noAppOpen, setNoAppOpenState] = useState<boolean>(() => readFlag(NOAPP_KEY) ?? !collab.available);
  const setNoAppOpen = useCallback((v: boolean) => {
    setNoAppOpenState(v);
    try {
      localStorage.setItem(NOAPP_KEY, v ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, []);
  // A request for the in-app AI (ReviewBar「✨直す」, the ⚙ AI 接続設定) opens its fold — the "adjust state on a prop
  // change" pattern (during render, not an effect). Not persisted: the remembered fold stays the user's own choice.
  const [prevAssist, setPrevAssist] = useState(assistKey);
  if (assistKey !== prevAssist) {
    setPrevAssist(assistKey);
    setNoAppOpenState(true);
  }

  const [panelH, setPanelH] = useState(() => {
    const saved = Number(localStorage.getItem(HEIGHT_KEY));
    return Number.isFinite(saved) && saved >= 220 ? saved : 360;
  });
  const dragging = useRef(false);
  useEffect(() => localStorage.setItem(HEIGHT_KEY, String(Math.round(panelH))), [panelH]);
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (dragging.current) setPanelH(Math.min(window.innerHeight - 120, Math.max(220, window.innerHeight - e.clientY)));
    };
    const onUp = () => {
      if (!dragging.current) return;
      dragging.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, []);

  return (
    <div data-testid="ai-hub" data-face={face} className="relative border-t border-accent/40 bg-void flex flex-col shrink-0" style={{ height: panelH }}>
      <div
        onMouseDown={(e) => {
          e.preventDefault();
          dragging.current = true;
          document.body.style.cursor = "row-resize";
          document.body.style.userSelect = "none";
        }}
        onDoubleClick={() => setPanelH(360)}
        title={t("aiPanel.resizeHint")}
        className="h-1.5 shrink-0 cursor-row-resize bg-edge hover:bg-accent transition-colors"
      />
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-edge">
        <span className="text-sm font-medium text-fg">✨ {t("aiHub.title")}</span>
        <span className="text-[11px] text-muted truncate">{t(`aiHub.lead.${face}`)}</span>
        <div className="flex-1" />
        <button onClick={onClose} className="text-muted hover:text-fg text-lg leading-none" title={t("aiPanel.close")}>
          ×
        </button>
      </div>

      <div className={`${noAppOpen ? "max-h-[45%] shrink-0" : "flex-1"} min-h-0 overflow-auto`}>
        <CollabPanel
          embedded
          onClose={onClose}
          available={collab.available}
          status={collab.status}
          url={collab.url}
          token={collab.token}
          hostJsonPath={collab.hostJsonPath}
          error={collab.error}
          onStart={collab.start}
          onStop={collab.stop}
          aiActive={collab.aiActive}
          grants={collab.grants}
          grantsRead={collab.grantsRead}
          onRevoke={(k) => void collab.revoke(k)}
          pendingCount={pendingApprovals}
        />
        {(face === "ready" || face === "changes") && (
          <div className="px-3 pb-3 space-y-3">
            {lists.error && <p role="alert" className="text-[11px] text-amber-300/80">{t("aiHub.listError", { reason: lists.error })}</p>}
            {face === "changes" && <AiChangeList lists={lists} followAi={follow.enabled} onFollowAiChange={follow.setEnabled} onJump={onJump} />}
            <AiAppAsks lists={lists} hostDocId={hostDocId} activeSlide={activeSlide} selected={selected} compact={face === "changes"} />
          </div>
        )}
      </div>

      <button
        onClick={() => setNoAppOpen(!noAppOpen)}
        aria-expanded={noAppOpen}
        data-testid="ai-noapp-toggle"
        className="shrink-0 flex items-center gap-1.5 px-3 py-1 border-t border-edge text-[11px] text-muted hover:text-fg bg-canvas"
      >
        <span>{noAppOpen ? "▾" : "▸"}</span>
        <span>{t("aiHub.noAppTitle")}</span>
        <span className="text-dim truncate">{t("aiHub.noAppHint")}</span>
      </button>
      {noAppOpen && children}
    </div>
  );
}
