/**
 * diagram-yaml.ts — #1058: the ONE reader of a diagram's YAML / JSON source, before DiagramSpecSchema.
 *
 * YAML reads an unquoted `2023` as a number, and the schema wants a string for a category name, a label or a
 * title, so a chart over years was rejected and stopped the whole export. A number written where a displayed text
 * belongs is taken as the text the author typed (`2.10` stays "2.10", `+3` stays "+3"). Only fields the schema
 * itself rejects for being a number are touched, so a source that parsed before gives the same data. Ids and
 * references (id / from / to / group …) are left alone: they are matched against each other, not displayed.
 *
 * #1090: a `\n` typed as two characters in a displayed text is the line break the author meant (YAML reads it as
 * one only between double quotes). A Windows path keeps its backslashes.
 *
 * Pure logic (R2).
 */
import * as yaml from "js-yaml";
import { DiagramSpecSchema } from "./schema";
import { loadYaml } from "./yaml-io";

/** Fields that hold displayed text (the list items of `categories` / `axes`, or the field itself). */
const TEXT_FIELDS = new Set(["categories", "axes", "totals", "highlight", "center", "sizeLabel", "title", "label", "sublabel", "name", "xlabel", "ylabel", "value", "delta", "ylabel2", "at", "text", "series", "values"]);

type Path = readonly PropertyKey[];
const at = (v: unknown, path: Path): unknown =>
  path.reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<PropertyKey, unknown>)[k] : undefined), v);

/** `data` with the numbers in its text fields turned into strings, spelled as in `source` when it is given. */
export function textFieldsAsStrings(written: unknown, source?: string): unknown {
  const data = source === undefined || source.includes("\\n") ? withLineBreaks(written) : written;
  const parsed = DiagramSpecSchema.safeParse(data);
  if (parsed.success) return data;
  const paths = parsed.error.issues
    .filter((i) => i.code === "invalid_type" && i.expected === "string" && typeof at(data, i.path) === "number")
    .map((i) => i.path)
    .filter((p) => p.includes("growth") || p[1] === "groups" || TEXT_FIELDS.has(String(p.findLast((k) => typeof k === "string"))));
  if (paths.length === 0) return data;
  const out = structuredClone(data);
  const typed = source === undefined ? undefined : asTyped(source);
  for (const p of paths) {
    const raw = at(typed, p);
    (at(out, p.slice(0, -1)) as Record<PropertyKey, unknown>)[p[p.length - 1]] = typeof raw === "string" ? raw : String(at(data, p));
  }
  return out;
}

/** A displayed text with its typed `\n` as line breaks. */
export const typedLineBreaks = (text: string): string =>
  /(?:^|[^A-Za-z])[A-Za-z]:\\|\\\\/.test(text) ? text : text.replace(/\\n/g, "\n");

/** `v` with the line breaks of its text fields; the same object when there is nothing to change. */
function withLineBreaks(v: unknown, key = ""): unknown {
  if (typeof v === "string") return TEXT_FIELDS.has(key) ? typedLineBreaks(v) : v;
  if (!v || typeof v !== "object") return v;
  const entries = Object.entries(v).map(([k, x]) => [k, x, withLineBreaks(x, Array.isArray(v) ? key : k)] as const);
  if (entries.every(([, x, y]) => x === y)) return v;
  return Array.isArray(v) ? entries.map(([, , y]) => y) : Object.fromEntries(entries.map(([k, , y]) => [k, y]));
}

/** The source with every scalar kept as the characters typed. */
function asTyped(source: string): unknown {
  try {
    return yaml.load(source, { schema: yaml.FAILSAFE_SCHEMA });
  } catch {
    return undefined;
  }
}

/** Read a diagram's YAML (throws on a syntax error, like loadYaml). */
export const loadDiagramYaml = (text: string): unknown => textFieldsAsStrings(loadYaml(text), text);

/** Read a diagram's JSON (throws on a syntax error, like JSON.parse). */
export const parseDiagramJsonText = (text: string): unknown => textFieldsAsStrings(JSON.parse(text), text);
