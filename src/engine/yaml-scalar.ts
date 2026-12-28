/** yaml-scalar.ts — text written as one YAML value that reads back as the same text. Pure (R2). */
import * as yaml from "js-yaml";

/** Always in double quotes. A missing value (a spec that did not pass the schema) is an empty text. */
export const quoted = (s: string | undefined | null): string =>
  `"${String(s ?? "").replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;

/** Without quotes where that is safe: `1`, `true` or `売上: 上期` would read back as something else (#1136). */
export function plainOrQuoted(s: string): string {
  try {
    if ((yaml.load(`k: ${s}`) as { k?: unknown }).k === s) return s;
  } catch { /* not valid without quotes */ }
  return quoted(s);
}
