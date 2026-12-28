/** slide-size.ts — the slide's size (inches) as the preview lays it out. The HTML exporter sizes its stage from the
 *  same numbers × scale, keeping the stage flush with the slide. */
export const SLIDE_W = 13.33;
export const SLIDE_H = 7.5;

/** The template's own slide size in inches; `TemplateData.slideSize` is set only when it is not 16:9 (#1087). */
export interface SlideSize { w: number; h: number }
export const slideSizeOf = (template?: { slideSize?: SlideSize } | null): SlideSize => template?.slideSize ?? { w: SLIDE_W, h: SLIDE_H };
