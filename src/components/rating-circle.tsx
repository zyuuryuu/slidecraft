/** rating-circle.tsx — a rating's partly filled circle (ADR-0052) as the picture on the form's buttons. */
import { filledPart } from "../engine/table-visuals";

/** The circle in the text colour, for a button. */
export function RatingIcon({ quarters }: { quarters: number }) {
  return (
    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" className="block">
      <circle cx="7" cy="7" r="6" fill={quarters === 4 ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.25" />
      {quarters > 0 && quarters < 4 && <path fill="currentColor" d={filledPart(7, 7, 6, quarters)} />}
    </svg>
  );
}
