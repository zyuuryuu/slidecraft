/**
 * ConnectSteps.tsx — つなぐ窓（ConnectDrawer）の中身。項目名は左に薄く、値は右に濃く置き、余白で区切る（#978）。
 *  - ConnectChoose: どのアプリに・何を・どこに書くか。見つからないアプリは薄く出す（選べば手で貼る内容をコピーできる）。
 *  - ConnectWaiting: 登録の結果・話しかけ方の例・接続待ちの状態。
 */
import { useState, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { AiApp, AiAppPlan, AiAppsLookup } from "../ipc/ai-apps";
import type { InstallOs } from "../ipc/mcp-install";
import type { useCollab } from "./useCollab";
import { collabStatusView } from "./collab-panel-view";
import { CONNECT_TARGETS, type ClaudeApp, type ConnectTarget } from "./connect-targets";
import { appOf, commandLines, planFor, shortPath, type RegisterFailure } from "./connect-view";

type Collab = ReturnType<typeof useCollab>;
export type Registered = "registered" | "already" | "copied" | "opened";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[96px_1fr] gap-4 py-3 leading-relaxed">
      <div className="text-muted">{label}</div>
      <div className="min-w-0 text-fg">{children}</div>
    </div>
  );
}
const isClaude = (app: AiApp): app is "claudeCode" | "claudeDesktop" => app === "claudeCode" || app === "claudeDesktop";
const Note = ({ children }: { children: ReactNode }) => <p className="text-xs text-muted leading-relaxed">{children}</p>;

/** ホストが動いていないとき: 理由と再開（登録しても、動いていなければつながらない）。 */
function HostDown({ collab }: { collab: Collab }) {
  const { t } = useTranslation();
  const view = collabStatusView(collab.status, false);
  if (!collab.available || view.action !== "start") return null;
  return (
    <Row label={t("connectTargets.row.state")}>
      <p role="alert">{t(`collabPanel.${view.key}`)}</p>
      {collab.error && <p className="text-xs text-rose-300 break-words">{collab.error}</p>}
      <button onClick={() => void collab.start()} className="mt-1 px-3 py-1 rounded border border-edge hover:bg-surface text-xs">{t("collabPanel.startButton")}</button>
    </Row>
  );
}

export function ConnectChoose({ listRef, lookup, plan, app, target, claudeApp, os, onTarget, onClaudeApp, failure, copyBlocked, collab }: {
  listRef: RefObject<HTMLDivElement | null>;
  lookup: AiAppsLookup | null;
  plan: AiAppPlan | null;
  app: AiApp;
  target: ConnectTarget;
  claudeApp: ClaudeApp;
  os: InstallOs;
  onTarget: (t: ConnectTarget) => void;
  onClaudeApp: (a: ClaudeApp) => void;
  failure: { why: RegisterFailure; copied: boolean } | null;
  copyBlocked: boolean;
  collab: Collab;
}) {
  const { t } = useTranslation();
  const name = t(`connectTargets.app.${app}`);
  const other: ClaudeApp = claudeApp === "code" ? "desktop" : "code";
  const otherApp = other === "code" ? "claudeCode" : "claudeDesktop";
  const otherClaudeFound = !!planFor(lookup, otherApp)?.found;
  const action = plan?.action;
  return (
    <div data-testid="connect-targets">
      <Row label={t("connectTargets.row.app")}>
        <div ref={listRef} role="group" aria-label={t("connectTargets.groupLabel")} className="-mx-3 -mt-1.5">
          {CONNECT_TARGETS.map((v) => {
            const p = planFor(lookup, appOf(v, claudeApp));
            const on = v === target;
            return (
              <button
                key={v} type="button" aria-pressed={on} onClick={() => onTarget(v)}
                className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-left ${on ? "bg-accent/15" : "hover:bg-surface"} ${p && !p.found ? "text-muted" : "text-fg"}`}
              >
                <span aria-hidden="true" className={`shrink-0 w-3.5 h-3.5 rounded-full ${on ? "border-4 border-accent" : "border border-edge2"}`} />
                <span>{t(`connectTargets.app.${appOf(v, claudeApp)}`)}</span>
                {p && <span className="ml-auto text-xs text-muted">{t(p.registered === "same" ? "connectTargets.registeredTag" : p.found ? "connectTargets.foundTag" : "connectTargets.notFoundTag")}</span>}
              </button>
            );
          })}
        </div>
      </Row>

      {isClaude(app) && (
        <Row label={t("connectTargets.row.usable")}>
          {t(`connectTargets.usable.${app}`)}
          {otherClaudeFound && (
            <div className="mt-2">
              <button type="button" onClick={() => onClaudeApp(other)} className="text-xs text-accent-soft hover:text-fg">
                {t("connectTargets.switchClaude", { app: t(`connectTargets.app.${otherApp}`) })}
              </button>
              <Note>{t(`connectTargets.usable.${otherApp}`)}</Note>
            </div>
          )}
        </Row>
      )}

      {lookup?.kind === "error" && <Row label={t("connectTargets.row.do")}><p role="alert">{t("connectTargets.failure.ipcError", { error: lookup.error })}</p></Row>}
      {plan?.registered === "same" && <Row label={t("connectTargets.row.registered")}>{t("connectTargets.how.already", { app: name })}</Row>}
      {action && plan.registered !== "same" && action.kind !== "manual" && (
        <>
          <Row label={t("connectTargets.row.do")}>
            {t(plan.registered === "different" ? "connectTargets.doReplace" : "connectTargets.doRegister", { app: name })}
            {action.kind === "command"
              ? commandLines(os, action).map((c) => <code key={c} className="mt-1 block text-xs text-fg2 wrap-anywhere">{c}</code>)
              : null}
            <Note>{t("connectTargets.doNote")}</Note>
          </Row>
          <Row label={t("connectTargets.row.where")}>
            <code className="text-xs wrap-anywhere" title={action.kind === "file" ? action.path : action.writes}>{shortPath(action.kind === "file" ? action.path : action.writes)}</code>
            <Note>{t(action.kind === "file" ? "connectTargets.whereFile" : "connectTargets.whereCommand")}</Note>
          </Row>
        </>
      )}
      {action?.kind === "manual" && (
        <Row label={t("connectTargets.row.do")}>
          {t(`connectTargets.failure.${action.reason}`, { path: shortPath(action.path), error: action.detail })}
          <Note>{t(`connectTargets.manual.${app}`)}</Note>
        </Row>
      )}
      {lookup?.kind === "browser" && <Row label={t("connectTargets.row.do")}>{t(`connectTargets.manual.${app}`)}</Row>}
      {plan && plan.registered !== "same" && action?.kind !== "manual" && (
        <Row label={t("connectTargets.row.after")}>{t(plan.restart ? "connectTargets.afterRestart" : "connectTargets.after", { app: name })}</Row>
      )}

      {failure && (
        <Row label={t("connectTargets.row.failed")}>
          <div role="alert" className="space-y-1">
            <p>{t(`connectTargets.failure.${failure.why.key}`, failure.why.params)}</p>
            {failure.why.output && <pre className="px-2 py-1 rounded bg-field text-fg2 text-[11px] whitespace-pre-wrap break-all max-h-32 overflow-auto">{failure.why.output}</pre>}
            {failure.copied && <p>{t("connectTargets.copiedNotice")} {t(`connectTargets.manual.${plan?.bundled ? "claudeCodeBundled" : app}`)}</p>}
          </div>
        </Row>
      )}
      {copyBlocked && <p role="alert" className="text-xs text-warn leading-relaxed">{t("collabPanel.copyFailedNotice")}</p>}
      <HostDown collab={collab} />
    </div>
  );
}

export function ConnectWaiting({ app, appName, how, restart, collab, hasDeck }: { app: AiApp; appName: string; how: Registered; restart: boolean; collab: Collab; hasDeck: boolean }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  const ask = t(hasDeck ? "aiHub.ask.reviewDeck" : "aiHub.ask.makeDeck");
  return (
    <div data-testid="connect-waiting">
      <Row label={t("connectTargets.row.registered")}>
        <p role="status">{(how === "registered" || how === "already") && <span className="text-ok">✓ </span>}{t(`connectTargets.how.${how}`, { app: appName })}</p>
        {isClaude(app) && <Note>{t("connectTargets.usableAt", { where: t(`connectTargets.usable.${app}`) })}</Note>}
        {how === "copied" && <Note>{t(`connectTargets.manual.${app}`)}</Note>}
      </Row>
      <Row label={t("connectTargets.row.next")}>
        {t(restart && how !== "already" ? "connectTargets.nextRestart" : "connectTargets.next", { app: appName })}
        <div className="mt-2 flex items-start gap-3 px-3 py-2.5 rounded-lg bg-field">
          <span className="flex-1 min-w-0">{ask}</span>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(ask);
                setCopied("copied");
              } catch {
                setCopied("failed");
              }
            }}
            className="shrink-0 px-2 py-0.5 rounded text-xs text-fg2 hover:bg-edge"
          >
            {t(copied === "copied" ? "aiHub.copied" : copied === "failed" ? "aiHub.copyFailed" : "aiHub.copy")}
          </button>
        </div>
      </Row>
      {collab.available && collab.status === "connected" && (
        <Row label={t("connectTargets.row.state")}>
          <span aria-hidden="true" className="inline-block w-2 h-2 mr-1.5 rounded-full bg-warn" />
          {t("connectTargets.waiting", { app: appName })}
          <Note>{t("connectTargets.waitingNote")}</Note>
        </Row>
      )}
      <HostDown collab={collab} />
    </div>
  );
}
