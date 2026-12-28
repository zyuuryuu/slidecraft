/**
 * app-quit.ts — what the close question tells the desktop side (#1033, src-tauri/src/app_quit.rs).
 */
async function call(command: string): Promise<void> {
  const { invoke } = await import("@tauri-apps/api/core");
  await invoke(command);
}

/** Show the window even if it is minimized, hidden or behind others: a question nobody sees blocks the quit. */
export const bringToFront = (): Promise<void> => call("bring_to_front");

/** The window stays open. macOS may be waiting for this answer (quit, log out); elsewhere it does nothing. */
export const quitCancelled = (): Promise<void> => call("quit_cancelled");
