/**
 * collab-panel-view.ts — #689: 協働パネルの 2 層（上＝状態 1 行＋停止・下＝「接続の設定」）のための
 * 純粋な判定。
 *
 *  - 一度つないだか（collabEverConnected）: 協働中（＝編集ロック中。判定は collab-lock.ts の collabEditLocked だけ・
 *    R8）か、許可したクライアントが 1 つ以上ある。許可はキーチェーンに残る（#727）ので、起動し直しても「つないだ後」。
 *  - 下の層（#952）: つないだことが無ければ接続先の選択をそのまま見せ、つないだ後は「…」から開いたときだけ。
 *    「つなぐ」を押したかの記憶は ai-settings-fold.ts の単一フラグ（loadFolded／saveFolded）をキーだけ別にして使う。
 *  - 状態行の文言（collabStatusView）: どの辞書キーを出すかをここだけで決める。
 */
import type { CollabStatus } from "../ipc/collab-projection";
import { loadFolded, saveFolded } from "./ai-settings-fold";

export function collabEverConnected(s: { locked: boolean; grants: readonly unknown[] | undefined }): boolean {
  return s.locked || (s.grants?.length ?? 0) > 0;
}

/** 開閉を決めてよいか（統括レビュー 要修正 a）: 許可したクライアントを読み終えた（useCollab の grantsRead＝
 *  キーチェーンの許可を host に渡し終えた）か、協働中か、協働がそもそも使えない（ブラウザ版）。読み終える前に
 *  決めると、起動直後に開いてから畳む（ちらつく）。 */
export function collabSetupDecidable(s: { available: boolean; locked: boolean; grantsRead: boolean }): boolean {
  return !s.available || s.locked || s.grantsRead;
}

/** 許可したクライアントを読み終えたか（collabSetupDecidable の grantsRead）。#775 所見 5: host が一度も起動
 *  できず（status=error）許可を読めていないときは、許可 0 として決める（初回ユーザに「接続の設定」を自動で開く）。 */
export function collabGrantsRead(s: { status: CollabStatus; grants: readonly unknown[] | undefined }): boolean {
  return s.grants !== undefined || s.status === "error";
}

/** 「つなぐ」を一度でも押したか（#952）。押す前は「接続先を選ぶ → つなぐ」だけを見せ、押した後（起動し直しても）は
 *  接続を確認・詳細（手で登録）・停止も出す。 */
export const CONNECT_TRIED_KEY = "slidecraft_connect_tried";
export const loadConnectTried = (): boolean => loadFolded(CONNECT_TRIED_KEY);
export const saveConnectTried = (): void => saveFolded(CONNECT_TRIED_KEY, true);

export type StatusKey = "statusCollaborating" | "waitingForAi" | "statusConnecting" | "statusError" | "statusDisconnected";

export interface CollabStatusView {
  key: StatusKey;
  /** The dot's colour class. */
  dot: string;
  /** 停止 (host running) or 再開 (stopped / failed); none while starting. */
  action: "stop" | "start" | null;
}

export function collabStatusView(status: CollabStatus, locked: boolean): CollabStatusView {
  if (status === "connected") {
    return locked
      ? { key: "statusCollaborating", dot: "bg-emerald-400", action: "stop" }
      : { key: "waitingForAi", dot: "bg-emerald-400/50", action: "stop" };
  }
  if (status === "connecting") return { key: "statusConnecting", dot: "bg-amber-400 animate-pulse", action: null };
  if (status === "error") return { key: "statusError", dot: "bg-rose-500", action: "start" };
  return { key: "statusDisconnected", dot: "bg-field", action: "start" };
}
