/**
 * diagram-detour.ts — where the line back to an earlier step runs (#1098).
 *
 * The layout engine sends it around the figure at a fixed place, near the right or lower edge of the SLIDE. Once the
 * figure is moved or enlarged into its frame that line runs off the slide, and counting it in makes the whole figure
 * small. The painter pulls it in to just outside the boxes and groups. Pure (R2).
 */
import type { ConnectionPoint } from "./layout-engine";
import type { DiagramSpec } from "./schema";

/** Distance of the line from the outermost box or group (inches): room for a label on either side. */
const DETOUR_GAP_IN = 0.4;

/** @param bounds what the line goes around, each [left, top, right, bottom]. */
export function nearDetour(
  points: ConnectionPoint[], bounds: readonly (readonly [number, number, number, number])[], direction: DiagramSpec["direction"],
): ConnectionPoint[] {
  if (points.length !== 4) return points;
  const vertical = direction === "TB" || direction === "BT";
  const edge = Math.max(...bounds.map((b) => (vertical ? b[2] : b[3]))) + DETOUR_GAP_IN;
  const [from, a, b, to] = points;
  return vertical
    ? [from, { ...a, x: Math.min(a.x, edge) }, { ...b, x: Math.min(b.x, edge) }, to]
    : [from, { ...a, y: Math.min(a.y, edge) }, { ...b, y: Math.min(b.y, edge) }, to];
}
