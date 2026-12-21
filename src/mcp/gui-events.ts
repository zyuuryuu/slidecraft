/**
 * gui-events.ts — #909 (ADR-0045 D4): how the collab host's change events reach the GUI on MCP 2026-07-28.
 *
 * On the 2025-era session the host sent its own notifications (`notifications/slidecraft/<event>`). The 2026-07-28
 * protocol only delivers server→client notifications on a `subscriptions/listen` stream, and only the standard
 * ones, so each event becomes a `notifications/resources/updated` for one of three FIXED host resources, with the
 * event's name and its unchanged payload in `_meta`. The payload object is the very one the session path sends
 * (host.ts builds it once), so the two paths cannot disagree on its content (R8).
 *
 * Why three fixed URIs and not one per doc (`deck://{docId}`): the SDK's listen filter matches resource URIs
 * exactly (SDK 2.6 listenRouter: `resourceSubscriptions.includes(uri)`), so a per-doc URI would make the GUI
 * re-open its stream whenever a doc opens — with a window in which changes are missed.
 *
 * Pure: no Node or DOM API. The host (src/mcp) encodes, the webview (src/ipc/collab-client.ts) decodes.
 */

/** The GUI's own 2026-07-28 endpoint on the host (GUI token only; its own event bus — ADR-0038 D3). */
export const GUI_PATH = "/gui";

export type GuiEvent = "deckChanged" | "documentOpened" | "documentClosed" | "clientApprovalsChanged" | "aiActive";

export const GUI_RESOURCES = {
  decks: "slidecraft://host/decks",
  documents: "slidecraft://host/documents",
  approvals: "slidecraft://host/approvals",
} as const;

const RESOURCE_OF: Record<GuiEvent, string> = {
  deckChanged: GUI_RESOURCES.decks,
  documentOpened: GUI_RESOURCES.documents,
  documentClosed: GUI_RESOURCES.documents,
  clientApprovalsChanged: GUI_RESOURCES.approvals,
  aiActive: GUI_RESOURCES.approvals,
};

/** What the GUI subscribes to: every host resource above. */
export const GUI_SUBSCRIPTIONS: readonly string[] = Object.values(GUI_RESOURCES);

export const EVENT_META_KEY = "io.slidecraft/event";
export const PARAMS_META_KEY = "io.slidecraft/params";

const EVENTS = new Set<string>(Object.keys(RESOURCE_OF));

/** The `resources/updated` an event becomes: its URI, and the params' `_meta` carrying the event and its payload. */
export function guiUpdateOf(event: GuiEvent, payload: Record<string, unknown>): { uri: string; params: { _meta: Record<string, unknown> } } {
  return { uri: RESOURCE_OF[event], params: { _meta: { [EVENT_META_KEY]: event, [PARAMS_META_KEY]: payload } } };
}

/** The event a received `notifications/resources/updated` params carries; null for anything else (not ours, or
 *  an event name this build does not know — ignored, as an unknown 2025 notification was). */
export function readGuiUpdate(params: unknown): { event: GuiEvent; payload: Record<string, unknown> } | null {
  const meta = (params as { _meta?: unknown } | undefined)?._meta as Record<string, unknown> | undefined;
  const event = meta?.[EVENT_META_KEY];
  const payload = meta?.[PARAMS_META_KEY];
  if (typeof event !== "string" || !EVENTS.has(event) || !payload || typeof payload !== "object") return null;
  return { event: event as GuiEvent, payload: payload as Record<string, unknown> };
}
