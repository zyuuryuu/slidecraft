/**
 * chart-look-edit.ts — the settings of a plan (gantt) and of a 2x2 figure that the slide form switches on and off: names in
 * the bars, circle sizes, filled quadrants, and the first row of a list that is not written yet (colours, phases). The
 * lists themselves are edited as tables (chart-table-edit). What is the default is not written. Pure (R2).
 */
import { readSource, setAt } from "./chart-table-edit";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const text = (v: unknown) => (v === undefined || v === null ? "" : String(v));

/** How a gantt chart is drawn (#1215): names inside the bars, and the month its years start with. `canAdd`: the lists
 *  that are not written yet. Null = no gantt chart. */
export interface PlanLook { roadmap: boolean; yearStart: number }
export type LookList = "colors" | "phases";

const settings = (source: string, type: string): Obj | null => {
  const raw = readSource(source);
  const own = raw?.type === type ? raw[type] : undefined;
  return isObj(own) ? own : null;
};

export function readPlanLook(source: string): (PlanLook & { canAdd: LookList[] }) | null {
  const g = settings(source, "gantt");
  if (!g) return null;
  const roadmap = g.style === "roadmap";
  return { roadmap, yearStart: Number(g.yearStart ?? 1), canAdd: roadmap ? (["phases", "colors"] as const).filter((k) => list(g[k]).length === 0) : [] };
}

export function setPlanLook(source: string, look: PlanLook): string {
  const styled = setAt(source, ["gantt", "style"], look.roadmap ? "roadmap" : undefined);
  return setAt(styled, ["gantt", "yearStart"], look.roadmap && look.yearStart !== 1 ? look.yearStart : undefined);
}

/** A 2x2 figure: whether its points are circles of a size, and which of the named quadrants are filled. */
export interface QuadrantLook { sizes: boolean; areas: { name: string; lit: boolean }[]; canAdd: LookList[] }

export function readQuadrantLook(source: string): QuadrantLook | null {
  const q = settings(source, "quadrant");
  if (!q) return null;
  const lit = Array.isArray(q.highlight) ? q.highlight.map(text) : [];
  return {
    sizes: list(q.points).some((p) => p.size !== undefined),
    areas: ["q2", "q1", "q3", "q4"].map((k) => text(q[k])).filter(Boolean).map((name) => ({ name, lit: lit.includes(name) })),
    canAdd: list(q.colors).length === 0 ? ["colors"] : [],
  };
}

/** Every point gets a size to change in the table, or loses it together with what the size meant. */
export function setQuadrantSizes(source: string, on: boolean): string {
  const count = list(settings(source, "quadrant")?.points).length;
  let next = on ? source : setAt(source, ["quadrant", "sizeLabel"], undefined);
  for (let i = 0; i < count; i++) next = setAt(next, ["quadrant", "points", i, "size"], on ? 1 : undefined);
  return next;
}

export function setQuadrantLit(source: string, name: string, on: boolean): string {
  const now = settings(source, "quadrant")?.highlight;
  const names = Array.isArray(now) ? now.map(text) : [];
  const next = on ? [...names.filter((n) => n !== name), name] : names.filter((n) => n !== name);
  return setAt(source, ["quadrant", "highlight"], next.length ? next : undefined);
}

/** The first row of a list that is not written yet, about a name that is there. */
export function addLookList(source: string, which: LookList): string {
  const raw = readSource(source);
  const type = text(raw?.type);
  const own = settings(source, type);
  if (!own) return source;
  const tasks = list(own.tasks);
  if (which === "phases") return setAt(source, [type, "phases"], [{ name: "1", start: 0, end: Math.max(1, ...tasks.map((t) => Number(t.end) || 0)) }]);
  const name = [text(own.q1), ...tasks.flatMap((t) => [text(t.section), text(t.name)]), ...list(own.points).map((p) => text(p.label))].find(Boolean) ?? "";
  return setAt(source, [type, "colors"], [{ name, color: "accent2" }]);
}
