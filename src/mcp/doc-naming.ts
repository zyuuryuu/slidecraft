/**
 * doc-naming.ts — what a document on the host is called (ADR-0047 D9, #1303). PURE.
 *
 * One made here (new_project / use_template) is called by its first slide's title, and follows it: the text is often written
 * after the document is made. Until someone writes a title it holds only a sample one → the template's name. An opened
 * project (open_project) keeps the name it came with.
 */
import { deckTitle } from "../engine/md-serializer";
import type { Session } from "./session";

/** `name` = what it is called while there is no title; `sample` = the title nobody wrote. */
export interface DocNaming { name: string; sample?: string }

/** A new document's name, and how it goes on. `markdown` = the manuscript it was made from, if any. */
export function nameNew(tool: string, s: Session, markdown: string | undefined): [title: string, naming: DocNaming | undefined] {
  const title = deckTitle(s.deck);
  const name = s.meta.templateName || "Untitled";
  if (tool === "open_project") return [title ?? name, undefined];
  const naming = { name, sample: markdown?.trim() ? undefined : title };
  return [titleNow(s, naming), naming];
}

export function titleNow(s: Session, { name, sample }: DocNaming): string {
  const title = deckTitle(s.deck);
  return title && title !== sample ? title : name;
}
