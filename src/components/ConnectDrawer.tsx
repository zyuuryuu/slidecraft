/**
 * ConnectDrawer.tsx — #978: AI アプリとつなぐための専用の窓。右から全高で出し、後ろをぼかす。
 *  - 選ぶ画面: 接続先 4 つと、つなぐと何をどこに書くか（#979 の plan）。主ボタン 1 つがその確認を兼ねる。
 *  - 待つ画面: 登録が済んだ後（または初めから登録済みのとき）。AI アプリでの話しかけ方と、接続待ちの状態。
 * つながったら閉じるのは AiHub（onConnected）。失敗は閉じずに理由を出し、内容をコピーする方式に切り替える。
 * 初めてのアプリの承認ダイアログ（CollabApprovalDialog）はこの窓より手前に出る: 承認待ちの間は背景クリックと Esc で
 * この窓を閉じず、フォーカスも閉じ込めない。
 */
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { registerAiApp, type AiApp } from "../ipc/ai-apps";
import { openAppLink } from "../ipc/app-link";
import { runningInTauri } from "../ipc/commands";
import type { useCollab } from "./useCollab";
import { collabEditLocked } from "./collab-lock";
import { loadConnectTried, saveConnectTried } from "./collab-panel-view";
import CollabSetup from "./CollabSetup";
import ConnectProgress from "./ConnectProgress";
import { ConnectChoose, ConnectWaiting, type Registered } from "./ConnectSteps";
import { cursorInstallLink, loadConnectTarget, manualText, saveConnectTarget, type ClaudeApp, type ConnectTarget } from "./connect-targets";
import { appOf, bundledCommand, connectStep, defaultClaudeApp, defaultTarget, planFor, registerFailure, type RegisterFailure } from "./connect-view";
import { plainBackdrop } from "./plain-backdrop";
import { useAiApps, useMcpInstall } from "./use-mcp-install";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./ui/sheet";

export const primaryBtn = "px-4 py-2 rounded-lg bg-accent hover:bg-accent-hi disabled:opacity-60 text-on-accent text-sm font-medium";
const ghostBtn = "px-3 py-2 rounded-lg text-sm text-fg2 hover:bg-surface";
const linkBtn = "text-xs text-accent-soft hover:text-fg text-left";

export interface ConnectDrawerProps {
  open: boolean;
  onClose: () => void;
  /** 「AI アプリなしで使う」 */
  onNoApp: () => void;
  collab: ReturnType<typeof useCollab>;
  pendingApprovals: number;
  /** つないだ後に「…」→ 接続の設定 から開いた: 接続先を選ぶ画面から始め、「つながらないとき」も出す。 */
  setup: boolean;
  /** 資料がある → 見直しの頼み方、無い → 作る頼み方を例に出す。 */
  hasDeck: boolean;
}

export default function ConnectDrawer(props: ConnectDrawerProps) {
  const { open, onClose, pendingApprovals } = props;
  const approving = pendingApprovals > 0;
  const listRef = useRef<HTMLDivElement>(null);
  const plain = open && plainBackdrop(runningInTauri());
  return (
    <Sheet
      open={open}
      modal={!approving}
      disablePointerDismissal={approving}
      onOpenChange={(next) => { if (!next && !approving) onClose(); }}
    >
      <SheetContent
        data-testid="connect-drawer"
        data-face="connect"
        overlayClassName={plain ? "bg-void/80" : "bg-void/60 backdrop-blur-[7px]"}
        className="sm:w-[540px] sm:rounded-l-2xl"
        initialFocus={() => listRef.current?.querySelector<HTMLElement>("[aria-pressed=true]") ?? true}
        // WebKit does not focus a clicked button, so "the previously focused element" is not enough.
        finalFocus={() => document.querySelector<HTMLElement>("[data-ai-button]") ?? true}
      >
        <DrawerBody {...props} listRef={listRef} />
      </SheetContent>
    </Sheet>
  );
}

function DrawerBody({ onClose, onNoApp, collab, pendingApprovals, setup, hasDeck, listRef }: ConnectDrawerProps & { listRef: React.RefObject<HTMLDivElement | null> }) {
  const { t } = useTranslation();
  const lookup = useAiApps();
  const install = useMcpInstall();
  const info = install?.kind === "resolved" ? install.info : null;
  const plans = lookup?.kind === "resolved" ? lookup.plans : [];

  const [remembered] = useState(loadConnectTarget);
  // null = follow what was found on this PC; a click pins the choice.
  const [pick, setPick] = useState<ConnectTarget | null>(null);
  const [claudePick, setClaudePick] = useState<ClaudeApp | null>(null);
  const target = pick ?? defaultTarget(plans, remembered);
  const claudeApp = claudePick ?? defaultClaudeApp(plans);
  const app = appOf(target, claudeApp);
  const plan = planFor(lookup, app);

  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ why: RegisterFailure; copied: boolean } | null>(null);
  const [copyBlocked, setCopyBlocked] = useState(false);
  /** 登録した（またはコピーした）アプリ。null = まだ。 */
  const [done, setDone] = useState<{ app: AiApp; how: Registered } | null>(null);
  const [choosing, setChoosing] = useState(setup);
  const [helpOpen, setHelpOpen] = useState(false);
  const [tried, setTried] = useState(loadConnectTried);

  // 登録済みのアプリが選ばれていれば、つなぐ操作を飛ばして話しかけ方から始める。
  const waiting = !choosing && (done ?? (plan?.registered === "same" ? { app, how: "already" as const } : null));
  const appName = (a: AiApp) => t(`connectTargets.app.${a}`);

  const reset = () => { setFailure(null); setCopyBlocked(false); };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(bundledCommand(info?.os ?? "linux", plan) ?? manualText(app, info));
      return true;
    } catch {
      setCopyBlocked(true);
      return false;
    }
  };
  const connect = async () => {
    reset();
    saveConnectTarget(target);
    saveConnectTried();
    setTried(true);
    if (plan?.registered === "same") {
      setDone({ app, how: "already" });
      setChoosing(false);
      return;
    }
    if (!plan || plan.action.kind === "manual") {
      // ここでは登録できない → Cursor は自分の確認画面を開き、ほかは手で貼る内容をコピーする。
      if (app === "cursor" && (await openAppLink(cursorInstallLink(info)))) setDone({ app, how: "opened" });
      else if (await copy()) setDone({ app, how: "copied" });
      else return;
      setChoosing(false);
      return;
    }
    setBusy(true);
    const why = registerFailure(await registerAiApp(app));
    if (why) setFailure({ why, copied: await copy() });
    else {
      setDone({ app, how: "registered" });
      setChoosing(false);
    }
    setBusy(false);
  };

  const help = tried || setup || !!failure;
  let footer: ReactNode;
  if (waiting) {
    footer = (
      <>
        <button className={`${ghostBtn} ml-auto`} onClick={() => { reset(); setDone(null); setChoosing(true); }}>{t("connectTargets.otherApp")}</button>
        <button className={ghostBtn} onClick={onClose}>{t("connectTargets.closeAndWait")}</button>
      </>
    );
  } else {
    const label = busy ? t("connectTargets.connecting")
      : plan?.registered === "same" ? t("connectTargets.showAsk")
      : plan && plan.action.kind !== "manual" ? t("connectTargets.connect", { app: appName(app) })
      : app === "cursor" ? t("connectTargets.openCursor") : t("connectTargets.copyManual");
    footer = (
      <>
        <button className={`${ghostBtn} ml-auto`} onClick={onClose}>{t("connectTargets.back")}</button>
        <button className={primaryBtn} data-testid="connect-main" disabled={busy || lookup === null} onClick={() => void connect()}>{label}</button>
      </>
    );
  }

  return (
    <>
      <div className="shrink-0 px-8 pt-6 pb-3">
        <div className="flex items-start">
          <SheetTitle className="text-lg font-semibold text-fg">{t("connectTargets.title")}</SheetTitle>
          <SheetClose className="ml-auto px-1.5 text-muted hover:text-fg text-lg leading-none" aria-label={t("aiPanel.close")} title={t("aiPanel.close")}>×</SheetClose>
        </div>
        <SheetDescription className="mt-1 text-[13px] text-muted">{t(collab.available ? "connectTargets.lead" : "aiHub.lead.unavailable")}</SheetDescription>
        <ConnectProgress current={connectStep({ registered: !!waiting && (waiting.how === "registered" || waiting.how === "already"), pendingApprovals })} />
      </div>
      <div className="flex-1 min-h-0 overflow-auto px-8 py-1 text-[13px]">
        {waiting ? (
          <ConnectWaiting app={waiting.app} appName={appName(waiting.app)} how={waiting.how} plan={planFor(lookup, waiting.app)} pendingApprovals={pendingApprovals} collab={collab} hasDeck={hasDeck} />
        ) : (
          <ConnectChoose
            listRef={listRef} lookup={lookup} plan={plan} app={app} target={target} claudeApp={claudeApp} os={info?.os ?? "linux"}
            onTarget={(v) => { reset(); setPick(v); }}
            onClaudeApp={(v) => { reset(); setPick("claude"); setClaudePick(v); }}
            failure={failure} copyBlocked={copyBlocked} collab={collab}
          />
        )}
        {help && helpOpen && (
          <div className="py-3 border-t border-edge/60">
            <CollabSetup
              connected={collab.available && collab.status === "connected"} locked={collabEditLocked({ status: collab.status, aiActive: !!collab.aiActive })}
              showMcpb={app === "claudeDesktop"} url={collab.url} token={collab.token} hostJsonPath={collab.hostJsonPath}
              grants={collab.grants} onRevoke={(k) => void collab.revoke(k)} onStop={() => void collab.stop()}
            />
          </div>
        )}
      </div>
      <div className="shrink-0 flex items-center gap-2 px-8 pt-3 pb-5">
        <div className="flex flex-col gap-1">
          <button className={linkBtn} data-testid="ai-noapp-toggle" onClick={onNoApp}>{t("aiHub.noAppTitle")}</button>
          {help && <button className={linkBtn} data-testid="connect-help" aria-expanded={helpOpen} onClick={() => setHelpOpen((v) => !v)}>{t("connectTargets.help")}</button>}
        </div>
        {footer}
      </div>
    </>
  );
}
