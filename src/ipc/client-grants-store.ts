/**
 * client-grants-store.ts — #727 (ADR-0040 D3-4): the AI clients the human allowed — each pair (clientInfo
 * name+version, client id) with its per-pair secret — kept at rest like the BYOK key (ADR-0016 F3): the OS
 * keychain on desktop, localStorage only where no keychain backend exists (then the same OS user can read it;
 * a hijacked webview could do anything with the GUI token anyway, so nothing new is exposed). The GUI hands the
 * list to the host over its own port at every connect (load_client_grants) — never via argv (D3-8).
 */
import type { StoredGrant } from "../mcp/host-approval";
import { secretBlobStore } from "./key-store";

export const CLIENT_GRANTS_STORAGE = "slidecraft_collab_client_grants";
const store = secretBlobStore("collab_client_grants", CLIENT_GRANTS_STORAGE);

type Pair = Pick<StoredGrant, "name" | "version" | "clientId">;
const samePair = (a: Pair, b: Pair): boolean => a.name === b.name && a.version === b.version && a.clientId === b.clientId;
const isGrant = (v: unknown): v is StoredGrant => {
  const g = v as Partial<StoredGrant> | null;
  return !!g && typeof g.name === "string" && typeof g.version === "string" && typeof g.clientId === "string" && typeof g.secret === "string";
};

/** The stored grants; a missing or corrupt blob reads as none (the client is simply asked again). */
export async function loadClientGrants(): Promise<StoredGrant[]> {
  const raw = await store.load();
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.filter(isGrant) : [];
  } catch {
    return [];
  }
}

// Every change is load → edit → save; run them one after another so two close together (an allow and a "claimed" mark)
// cannot overwrite each other.
let tail: Promise<unknown> = Promise.resolve();
function inTurn(change: () => Promise<void>): Promise<void> {
  const run = tail.then(change);
  tail = run.catch(() => {});
  return run;
}

/** Add (or replace — one entry per pair) a grant the human just allowed. */
export function addClientGrant(g: StoredGrant): Promise<void> {
  return inTurn(async () => {
    const rest = (await loadClientGrants()).filter((x) => !samePair(x, g));
    await store.save(JSON.stringify([...rest, g]));
  });
}

/** #1007: these pairs' adapters fetched their secret — from the next launch on, only a proof passes for them. No-op
 *  (nothing written) when none of them is marked unfetched. */
export function markClientGrantsClaimed(pairs: readonly Pair[]): Promise<void> {
  return inTurn(async () => {
    const all = await loadClientGrants();
    const due = (g: StoredGrant): boolean => g.claimed === false && pairs.some((p) => samePair(p, g));
    if (all.some(due)) await store.save(JSON.stringify(all.map((g) => (due(g) ? { ...g, claimed: undefined } : g))));
  });
}

/** #1007: the pairs whose secret nobody had fetched when last seen (kept by useCollab). `settle` returns the ones the
 *  host now shows as fetched — so the keychain is read only when there is something to mark. */
export class UnclaimedPairs {
  private pairs: Pair[] = [];

  watch(grants: ReadonlyArray<Pair & { claimed?: false }>): void {
    for (const g of grants) if (g.claimed === false && !this.pairs.some((p) => samePair(p, g))) this.pairs.push({ name: g.name, version: g.version, clientId: g.clientId });
  }

  settle(view: ReadonlyArray<{ name: string; version: string; clientId?: string; claimed?: false }>): Pair[] {
    const fetched = this.pairs.filter((p) => view.some((g) => g.clientId !== undefined && g.claimed !== false && samePair(p, { ...g, clientId: g.clientId })));
    this.pairs = this.pairs.filter((p) => !fetched.includes(p));
    return fetched;
  }
}

/** Forget a revoked pair. */
export function removeClientGrant(p: Pair): Promise<void> {
  return inTurn(async () => store.save(JSON.stringify((await loadClientGrants()).filter((x) => !samePair(x, p)))));
}
