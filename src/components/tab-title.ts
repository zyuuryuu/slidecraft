/** tab-title.ts — what the human knows a tab by: its name, or the first slide's title while it has none. */
import i18n from "../i18n";
import { deckTitle } from "../engine/md-serializer";
import type { DocState } from "./useDocumentStore";

export function tabTitle(d: Pick<DocState, "title" | "history">): string {
  return d.title && d.title !== i18n.t("controller.untitledDoc") ? d.title : (deckTitle(d.history.present) ?? d.title);
}
