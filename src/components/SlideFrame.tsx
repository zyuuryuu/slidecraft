/**
 * SlideFrame.tsx — #1087: a slide that is not 16:9. Every layer of SlideCard places itself in % of a 13.33×7.5in canvas
 * and the figure SVGs share that viewBox, so this lays the same canvas, in inches, over the real page from its top left
 * corner: an object lands where the PPTX puts it, and the card is as large as the page. On a 16:9 slide there is no
 * frame, so its markup does not change.
 */
import type { ReactNode } from "react";
import { SLIDE_H, SLIDE_W, type SlideSize } from "./slide-size";

/** A page taller or wider than the canvas (A4 portrait) goes on past it: figures must not be cut there. */
const UNCUT = "[data-slide-frame] svg{overflow:visible}";

export default function SlideFrame({ size, children }: { size?: SlideSize; children: ReactNode }) {
  if (!size) return <>{children}</>;
  return (
    <div data-slide-frame="" style={{ position: "absolute", left: 0, top: 0, width: `${(SLIDE_W / size.w) * 100}%`, height: `${(SLIDE_H / size.h) * 100}%` }}>
      <style>{UNCUT}</style>
      {children}
    </div>
  );
}
