/** tab-title.ts — what the human knows a tab by: its name; while it has none, what the host calls it (a deck the AI made,
 *  #1303: the AI is told the same name), or the first slide's title. */
import i18n from "../i18n";
import { deckTitle } from "../engine/md-serializer";
import type { DocState } from "./useDocumentStore";

export function tabTitle(d: Pick<DocState, "title" | "hostTitle" | "history">): string {
  const untitled = i18n.t("controller.untitledDoc");
  return d.title && d.title !== untitled ? d.title : d.hostTitle || deckTitle(d.history.present) || d.title || untitled;
}
