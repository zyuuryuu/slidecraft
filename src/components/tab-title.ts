/** tab-title.ts — what the human knows a tab by: its name; while it has none, what the host calls it (a deck the AI made,
 *  #1303: the AI is told the same name), or the first slide's title. */
import i18n from "../i18n";
import { deckTitle } from "../engine/md-serializer";
import type { DocState } from "./useDocumentStore";

/** 「無題」 in any language: the document may be older than the last language change. */
const isUntitled = (title: string): boolean =>
  !title || Object.keys(i18n.options.resources ?? {}).some((lng) => title === i18n.t("controller.untitledDoc", { lng }));

export function tabTitle(d: Pick<DocState, "title" | "hostTitle" | "history">): string {
  return isUntitled(d.title) ? d.hostTitle || deckTitle(d.history.present) || i18n.t("controller.untitledDoc") : d.title;
}
