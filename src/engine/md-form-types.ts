/**
 * md-form-types.ts — the auto-generated form's model (prototype): what md-form-shapes detects in a slide's
 * Markdown and what the form draws. Types only.
 */
import type { LineKind } from "./md-form-lines";

/** A label: one of the form's own words (the UI translates it) or a word taken from the manuscript itself. */
export type MdLabel = { key: MdLabelKey } | { text: string };
export type MdLabelKey =
  | "title" | "subtitle" | "category" | "date" | "footer" | "callout" | "source" | "kicker" | "notes"
  | "heading" | "content" | "name" | "value" | "extra" | "day" | "plan" | "before" | "after" | "done" | "task"
  | "text" | "bullets" | "figure" | "code" | "layoutBlock" | "whole";

/** A replacement of source[start, end) by `text`. */
export interface Splice { start: number; end: number; text: string }

export interface MdField {
  id: string;
  label: MdLabel;
  /** line = one line; text = free lines; bullets = one item per line, without `- `; code = verbatim; check = on/off. */
  kind: "line" | "text" | "bullets" | "code" | "check";
  /** What the input shows. "" for a field the manuscript does not have yet. */
  value: string;
  /** The edit that makes the source read `value`; null = it cannot be written in this place. */
  splice: (value: string) => Splice | null;
  /** The kinds of line this field may turn its own lines into (guards the rest of the manuscript). */
  allow: readonly LineKind[];
  /** The manuscript does not have it yet (typing adds the line). */
  absent?: boolean;
  /** Drawn, never edited (a merged table cell's `<<` / `^^`). */
  locked?: boolean;
}

/** steps = ordered; kpi = name/value/extra; compare = two sides; cards = heading + content; pairs / values /
 *  schedule / change = one line each split in two; checks = `[ ]` lines; records = every item has the same named rows. */
export type MdShape = "steps" | "kpi" | "compare" | "cards" | "records" | "pairs" | "values" | "schedule" | "change" | "checks";

export interface MdItem {
  /** Source range that moves / is deleted as one. */
  start: number;
  end: number;
  fields: MdField[];
  /** `<!-- step * -->`: the current step. */
  current?: boolean;
}

export type MdBlock =
  | { type: "field"; id: string; field: MdField }
  | { type: "heading"; id: string; field: MdField }
  | { type: "table"; id: string; rows: MdField[][] }
  | { type: "items"; id: string; shape: MdShape; items: MdItem[]; ordered: boolean; /** what stands between two items */ gap: string; /** the whole block as one field */ raw: MdField };

/** A line the form shows but does not edit: a directive, a comment or an image. */
export interface MdKept { kind: "directive" | "comment" | "image" | "other"; text: string }

export interface MdForm {
  source: string;
  /** Title, subtitle, cover rows … that the manuscript has. */
  head: MdField[];
  body: MdBlock[];
  /** Takeaway / source, then speaker notes. */
  tail: MdField[];
  /** Fields the manuscript does not have, offered as chips. */
  addable: MdField[];
  kept: MdKept[];
}
