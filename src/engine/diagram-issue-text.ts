/**
 * diagram-issue-text.ts — #1093: why a diagram's source is not valid, in words its author can act on. The schema's own
 * reasons are English and name neither the value written nor what to write instead. Pure logic (R2).
 */
import type { z } from "zod/v4";

type Issue = z.core.$ZodIssue;

const KIND: Record<string, string> = {
  number: "数値", string: "文字", array: "並び（[ ] か行頭の -）", boolean: "true か false", object: "「項目: 値」のまとまり", record: "「項目: 値」のまとまり",
};

const valueAt = (v: unknown, path: readonly PropertyKey[]): unknown =>
  path.reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<PropertyKey, unknown>)[k] : undefined), v);

const shown = (v: unknown): string => {
  const text = typeof v === "string" ? v : JSON.stringify(v) ?? String(v);
  return text.length > 30 ? `${text.slice(0, 30)}…` : text;
};

function reason(issue: Issue, value: unknown): string {
  if (issue.code === "invalid_value") {
    const known = issue.values.map(String).join(" / ");
    return value === undefined ? `書かれていません。次のどれかを書きます: ${known}` : `「${shown(value)}」は使えません。使えるもの: ${known}`;
  }
  if (issue.code === "invalid_type") {
    const kind = KIND[issue.expected] ?? issue.expected;
    if (value === undefined || value === null) return `${kind}が必要ですが、書かれていません`;
    if (issue.expected === "number" && typeof value === "string" && /^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(value.trim())) {
      return `数値にカンマは付けません。「${value}」は ${value.trim().replace(/,/g, "")} と書きます`;
    }
    if (issue.expected === "number" && typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return `数値は引用符で囲まず、${value.trim()} と書きます`;
    return `${kind}で書きます（今は「${shown(value)}」）`;
  }
  return issue.message;
}

/** `path: reason` for one issue the schema found in `raw`. */
export const diagramIssueText = (issue: Issue, raw: unknown): string => `${issue.path.join(".") || "全体"}: ${reason(issue, valueAt(raw, issue.path))}`;

/** A YAML syntax error, with the line in the figure's source when it is known. */
export function yamlErrorText(e: unknown): string {
  const text = e instanceof Error ? e.message.split("\n")[0] : String(e);
  const line = (e as { mark?: { line?: number } } | null)?.mark?.line;
  return `YAML の書き方が正しくありません${line === undefined ? "" : `（図の ${line + 1} 行目あたり）`}: ${text}`;
}
