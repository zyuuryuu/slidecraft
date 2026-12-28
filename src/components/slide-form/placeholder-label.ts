/**
 * placeholder-label.ts — #990: what the slide form calls a text field, in the user's words (題名・本文・結論 …),
 * and the order the fields come in. The role is placeholderRole / slideIdxRole / fieldSlotOf's (R8); a box whose
 * role is unknown keeps the template's own name.
 */
import i18n from "../../i18n";
import type { LayoutInfo } from "../../engine/template-loader";
import { placeholderRole, slideIdxRole } from "../../engine/template-catalog";
import { fieldSlotOf } from "../../engine/field-rows";

/** Roles with a word of their own, in the order the form lists them. */
const ROLES = ["title", "subtitle", "body", "callout", "source", "kicker", "sticker", "tracker", "category", "date", "footer"] as const;
export type TextRole = (typeof ROLES)[number];

const isTextRole = (r: string): r is TextRole => (ROLES as readonly string[]).includes(r);

export interface FieldName {
  /** undefined = unknown (a picture frame, a template's own extra box). */
  role?: TextRole;
  label: string;
  /** The template's name and number of the box, for the tooltip. */
  internal?: string;
}

/** The field for layout box `phIdx`, or for content `contentIdx` that has no box. */
export function fieldName(phIdx: string | undefined, contentIdx: string, layout: LayoutInfo | undefined): FieldName {
  const ph = layout?.placeholders.find((p) => p.idx === phIdx);
  const found = ph ? fieldSlotOf(ph) ?? placeholderRole(ph) : slideIdxRole(contentIdx, false);
  const role = isTextRole(found) ? found : undefined;
  return {
    ...(role ? { role } : {}),
    label: role ? i18n.t(`slideForm.role.${role}`) : ph?.name || i18n.t("slideForm.role.other", { idx: phIdx ?? contentIdx }),
    ...(ph ? { internal: `${ph.name} (idx ${ph.idx})` } : {}),
  };
}

export const roleOrder = (role: TextRole | undefined): number => (role ? ROLES.indexOf(role) : ROLES.indexOf("body") + 0.5);

/** The name of a layout box (the image's "→ box" line). */
export function placeholderLabel(idx: string, layout: LayoutInfo | undefined): string {
  return fieldName(idx, idx, layout).label;
}
