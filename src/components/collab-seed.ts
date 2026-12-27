/**
 * collab-seed.ts — what the GUI loads onto the collab host for every AI: the master registry (register_templates — the
 * AI picks by id, bytes stay host-side). #727 (ADR-0040 D1): it runs when an ALLOWED AI makes its first call (the host's
 * aiActive), not when the host starts; the host holds that call until the GUI reports report_seed. The open deck is NOT
 * loaded here: a document reaches the host only when the human shares it (collab-sharing.ts, ADR-0047 D2).
 */
import type { MasterEntry } from "./useMasterRegistry";

/** btoa can't take a huge spread; chunk the bytes so a few-hundred-KB template encodes safely. */
export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(bin);
}

export interface SeedInput {
  callTool: <T = unknown>(name: string, args?: Record<string, unknown>) => Promise<T>;
  masters: MasterEntry[];
  getMasterBytes: (id: string) => Promise<Uint8Array>;
}

/** Upload the templates — best-effort: collaboration still works without them. */
export async function seedTemplates(i: SeedInput): Promise<void> {
  try {
    const items = (
      await Promise.all(
        i.masters.map(async (m) => {
          // ONE bad master drops only itself (register_templates is full-replace: a rejected Promise.all would
          // empty the AI picker) — matches App.tsx handleSelectMaster.
          const bytes = await i.getMasterBytes(m.id).catch(() => null);
          return bytes ? { id: m.id, name: m.name, builtin: m.builtin, bytesBase64: bytesToBase64(bytes) } : null;
        }),
      )
    ).filter((x): x is NonNullable<typeof x> => x !== null);
    if (items.length) await i.callTool("register_templates", { templates: items });
  } catch {
    /* template upload is best-effort — collaboration still works without it */
  }
}
