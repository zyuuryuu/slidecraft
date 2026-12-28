/**
 * tool-schema.ts — ADR-0051: the input schema an AI connection is SHOWN. tools/list is sent with every session, so it
 * leaves out what tells a model nothing: the JSON Schema dialect line, the safe-integer bounds zod writes on every
 * integer, and the two fields only the GUI fills (opId / expectedRev). What is ACCEPTED does not change: the same zod
 * object validates the call.
 */
import { z } from "zod";

const GUI_FIELDS = ["opId", "expectedRev"];

function trimmed(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(trimmed);
  if (!v || typeof v !== "object") return v;
  return Object.fromEntries(
    Object.entries(v).flatMap(([k, x]) =>
      (k === "minimum" && x === Number.MIN_SAFE_INTEGER) || (k === "maximum" && x === Number.MAX_SAFE_INTEGER) ? [] : [[k, trimmed(x)]],
    ),
  );
}

/** The same schema with a shorter JSON Schema (Standard Schema interface — what the SDK reads). */
export function shownSchema(shape: z.ZodRawShape) {
  const std = z.object(shape)["~standard"];
  return {
    "~standard": {
      version: std.version,
      vendor: std.vendor,
      validate: std.validate,
      jsonSchema: {
        input: (o: Parameters<typeof std.jsonSchema.input>[0]) => {
          const { properties, ...rest } = trimmed(std.jsonSchema.input(o)) as Record<string, unknown> & { properties?: Record<string, unknown> };
          delete rest.$schema;
          return { ...rest, properties: Object.fromEntries(Object.entries(properties ?? {}).filter(([k]) => !GUI_FIELDS.includes(k))) };
        },
        output: std.jsonSchema.output,
      },
    },
  };
}
