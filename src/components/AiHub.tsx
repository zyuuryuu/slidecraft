/**
 * AiHub.tsx — ✨ AI の入れ物（ADR-0042 D2・#978）。編集画面（content）を包み、接続の状態で出し方を変える（hubShape）:
 *  1. つなぐ前 → つなぐ窓（ConnectDrawer・右から全高・背景をぼかす）。つながったら自動で閉じ、一言知らせる。
 *  2. つないだ後 → 右の細い列（ぼかさない）。頼み方・伝わっている選択・依頼メモ（AiAppAsks）／AI の変更の一覧（AiChangeList）。
 *  3. 「AI アプリなしで使う」→ 下のパネルにアプリ内 AI（AiPanel・inApp）。新しい機能はアプリ内 AI に足さない（D1）。
 * content は出し方が変わっても作り直さない（編集中の入力を失わないため、DOM の位置を固定する）。
 * 上部バーのボタン数は変えない（ADR-0039 の UX 予算）。
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import CollabPanel from "./CollabPanel";
import ConnectDrawer from "./ConnectDrawer";
import AiChangeList from "./AiChangeList";
import AiAppAsks from "./AiAppAsks";
import { hubFace, hubShape, newlyAllowed } from "./ai-hub-view";
import { collabEditLocked } from "./collab-lock";
import { collabSetupDecidable } from "./collab-panel-view";
import type { AiHostLists } from "./useAiHostLists";
import type { useCollab } from "./useCollab";
import type { CollabSharing } from "./useCollabSharing";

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

export interface AiHubRequest { section: "inApp" | "aiApp"; ts: number }

export interface AiHubProps {
  open: boolean;
  onClose: () => void;
  /** AI アプリがつながった瞬間（窓を閉じるのと一言の通知は App）。name は分かるときだけ。 */
  onConnected: (name: string | null, drawerOpen: boolean) => void;
  collab: ReturnType<typeof useCollab>;
  follow: { enabled: boolean; setEnabled: (v: boolean) => void };
  pendingApprovals: number;
  /** The host doc the active tab mirrors (undefined = a local tab). */
  hostDocId: string | undefined;
  hasDeck: boolean;
  activeSlide: number;
  selected: ReadonlySet<number>;
  /** 「AI に共有」 for the tab in front, and the titles of the shared documents. */
  sharing: Pick<CollabSharing, "canShare" | "share" | "titleOf" | "activeId">;
  /** The host lists (App reads them once — the thumbnail list shares the memos). */
  lists: AiHostLists;
  onJump: (index: number) => void;
  /** Something asked for one of the two sections (ReviewBar「✨直す」→ in-app AI, a memo badge → AI app). */
  request?: AiHubRequest;
  /** The in-app AI (AiPanel). */
  inApp: ReactNode;
  /** The editing surface. */
  children: ReactNode;
}

/** つながった瞬間を 1 回だけ知らせる: 新しく許可された、または窓を開いている間に許可済みのアプリが動き始めた。 */
function useConnectedMoment(collab: AiHubProps["collab"], drawerOpen: boolean, onConnected: AiHubProps["onConnected"]) {
  const known = useRef<Set<string> | null>(null);
  const wasActive = useRef(false);
  const wasOpen = useRef(false); // the connection itself already turns the drawer into the column → ask what was open before it
  const grants = collab.grants;
  const active = !!collab.aiActive;
  // Layout effect: the drawer closes in the same frame the state changes (no flash of the connected column).
  useLayoutEffect(() => {
    const name = grants ? newlyAllowed(known.current, grants) : null;
    if (grants) known.current = new Set(grants.map((g) => g.key));
    const started = active && !wasActive.current;
    wasActive.current = active;
    const fromDrawer = wasOpen.current || drawerOpen;
    wasOpen.current = drawerOpen;
    if (name !== null || (started && fromDrawer)) onConnected(name, fromDrawer);
  }, [grants, active, drawerOpen, onConnected]);
}

export default function AiHub(props: AiHubProps) {
  const { open, onClose, onConnected, collab, follow, pendingApprovals, hostDocId, hasDeck, activeSlide, selected, sharing, lists, onJump, request, inApp, children } = props;
  const { t } = useTranslation();
  const face = hubFace({ available: collab.available, aiConnected: !!collab.aiActive, everAllowed: (collab.grants?.length ?? 0) > 0, changes: lists.changes });
  const locked = collabEditLocked({ status: collab.status, aiActive: !!collab.aiActive });
  const decided = collabSetupDecidable({ available: collab.available, locked, grantsRead: collab.grantsRead });

  // The in-app AI replaces the AI-app section, so a remembered 「開いた」 must not hide the asks / the AI's changes from
  // someone who has connected an app: it applies only until then. null = the user has not chosen in this opening.
  const remembered = () => readFlag(NOAPP_KEY) ?? !collab.available;
  const [noAppDefault, setNoAppDefault] = useState(remembered);
  const [noAppPick, setNoAppPick] = useState<boolean | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const noAppOpen = noAppPick ?? (noAppDefault && (face === "connect" || face === "unavailable"));
  const setNoAppOpen = (v: boolean) => {
    setNoAppPick(v);
    setSetupOpen(false);
    try {
      localStorage.setItem(NOAPP_KEY, v ? "1" : "0");
    } catch {
      /* ignore */
    }
  };
  // Each opening (and each request) starts afresh — the "adjust state on a prop change" pattern (during render, not an
  // effect). A request is not persisted: the remembered choice stays the user's own.
  const [prev, setPrev] = useState<{ open: boolean; request?: AiHubRequest }>({ open: false });
  if (open !== prev.open || request !== prev.request) {
    setPrev({ open, request });
    if (open) {
      if (request) setNoAppPick(request.section === "inApp");
      else if (!prev.open) setNoAppPick(null);
      if (!prev.open) setNoAppDefault(remembered());
      setSetupOpen(false);
    }
  }

  const shared = collab.approvals?.sharing;

  const shape = hubShape({ open, face, decided, noAppOpen, setupOpen });
  useConnectedMoment(collab, shape === "drawer", onConnected);
  const closeDrawer = () => {
    if (setupOpen) setSetupOpen(false); // back to the column it was opened from
    else onClose();
  };

  return (
    <div className="relative flex-1 flex min-h-0">
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        {children}
        {shape === "inApp" && <InAppDock onClose={onClose} onBack={() => setNoAppOpen(false)}>{inApp}</InAppDock>}
      </div>
      {shape === "column" && (
        <aside data-testid="ai-hub" data-face={face} aria-label={t("aiHub.title")} className="w-[300px] shrink-0 flex flex-col min-h-0 border-l border-edge bg-canvas max-[900px]:absolute max-[900px]:inset-y-0 max-[900px]:right-0 max-[900px]:z-20 max-[900px]:shadow-2xl" /* a narrow window has no room beside the editor → over it */>
          <div className="flex-1 min-h-0 overflow-auto px-4 py-3">
            <CollabPanel
              status={collab.status} error={collab.error} onStart={collab.start} onStop={collab.stop} onOpenSetup={() => setSetupOpen(true)} onClose={onClose}
              aiActive={collab.aiActive} grants={collab.grants} onRevoke={(k) => void collab.revoke(k)}
              documents={{ permissions: shared?.documents.flatMap((d) => d.permissions) ?? [], titleOf: sharing.titleOf, onRevoke: (id) => void collab.revokeDocument(id) }} pendingCount={pendingApprovals}
            >
              {(face === "ready" || face === "changes") && (
                <div className="space-y-5">
                  {lists.error && <p role="alert" className="text-[11px] text-amber-300/80">{t("aiHub.listError", { reason: lists.error })}</p>}
                  {face === "changes" && <AiChangeList lists={lists} followAi={follow.enabled} onFollowAiChange={follow.setEnabled} onJump={onJump} />}
                  <AiAppAsks lists={lists} hostDocId={hostDocId} activeSlide={activeSlide} selected={selected} compact={face === "changes" || !!hostDocId}
                    share={{ sharing, doc: shared?.documents.find((d) => d.docId === hostDocId), appNames: (collab.grants ?? []).map((g) => g.name) }} />
                </div>
              )}
            </CollabPanel>
          </div>
          <button data-testid="ai-noapp-toggle" onClick={() => setNoAppOpen(true)} className="shrink-0 px-4 py-2 text-left text-[11px] text-muted hover:text-fg">
            {t("aiHub.noAppTitle")}
          </button>
        </aside>
      )}
      <ConnectDrawer
        open={shape === "drawer"} onClose={closeDrawer} onNoApp={() => setNoAppOpen(true)} collab={collab} pendingApprovals={pendingApprovals}
        setup={setupOpen} hasDeck={hasDeck}
      />
    </div>
  );
}

/** 「AI アプリなしで使う」の下のパネル。高さはドラッグで変えられる（以前のドックと同じ記憶キー）。 */
function InAppDock({ onClose, onBack, children }: { onClose: () => void; onBack: () => void; children: ReactNode }) {
  const { t } = useTranslation();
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
    <div data-testid="ai-hub" data-face="inApp" className="relative border-t border-accent/40 bg-void flex flex-col shrink-0" style={{ height: panelH }}>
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
      <div className="flex items-center gap-3 px-3 py-1.5 border-b border-edge">
        <span className="shrink-0 text-sm font-medium text-fg">✨ {t("aiHub.noAppTitle")}</span>
        <span className="text-[11px] text-muted truncate">{t("aiHub.noAppHint")}</span>
        <button data-testid="ai-noapp-toggle" onClick={onBack} className="ml-auto shrink-0 text-[11px] text-accent-soft hover:text-fg">{t("aiHub.noAppBack")}</button>
        <button onClick={onClose} className="shrink-0 text-muted hover:text-fg text-lg leading-none" title={t("aiPanel.close")} aria-label={t("aiPanel.close")}>
          ×
        </button>
      </div>
      {children}
    </div>
  );
}
