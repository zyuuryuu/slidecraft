/**
 * left-out.ts — what a PDF / PNG export could not show, said once in its reply: figures that are not valid (#1093) and
 * text past the bottom of the page. Nothing when everything is there.
 */
import { cutTextSlides } from "../engine/cut-text";
import { missingFigures, requireLoaded, type Session } from "./session";

const CUT_NOTE = "この番号（0 始まり）のスライドは文字が下にはみ出し、書き出したファイルでは途中で切れている。get_slide_fix_request で短くするか、分けてから書き出し直す";

export function leftOut(s: Session): ReturnType<typeof missingFigures> & { cutText?: { slides: number[]; note: string } } {
  const { deck, template, catalog } = requireLoaded(s);
  const slides = cutTextSlides(deck, template, catalog);
  return { ...missingFigures(deck), ...(slides.length ? { cutText: { slides, note: CUT_NOTE } } : {}) };
}
