/**
 * host-connections.ts — ADR-0047 D1/D3 (#1008 / #1011): the AI connections that are alive on the collab host, and who
 * each one is. Several sessions of ONE AI app share one client id (client-credentials.ts keeps one file per app), so a
 * connection is identified by its own key — the attach handle (2026-07-28 leg) or the mcp-session-id (2025 leg) —
 * never by the client id: a second session must not displace the first.
 *
 * An adapter gives its handle back when it exits (POST /auth/release). One that dies without doing so leaves its handle
 * behind; MAX_PER_CLIENT bounds that by dropping the least recently USED one. Dropping a live handle is harmless: the
 * host answers `authorization-expired` and the adapter re-applies by itself (adaptive-front.ts). PURE (no transport).
 */

/** Who made a change, as the GUI shows it. `seq` tells sessions of the same app apart (1, 2, …; never reused in a launch). */
export interface Actor {
  /** opaque, per connection (NOT the attach handle, which is a credential) */
  id: string;
  name: string;
  seq: number;
}

export const MAX_PER_CLIENT = 32;

interface Entry {
  clientId?: string;
  actor: Actor;
}

export class AiConnections {
  private readonly byKey = new Map<string, Entry>(); // insertion order = least recently used first
  private readonly seqOf = new Map<string, number>(); // app name → last number given
  private count = 0;
  private readonly maxPerClient: number;

  constructor(maxPerClient: number = MAX_PER_CLIENT) {
    this.maxPerClient = maxPerClient;
  }

  /** Register a connection. Returns the keys dropped to stay under the per-client bound (the host forgets them). */
  add(key: string, name: string, clientId?: string): string[] {
    const seq = (this.seqOf.get(name) ?? 0) + 1;
    this.seqOf.set(name, seq);
    this.byKey.set(key, { clientId, actor: { id: `ai-${++this.count}`, name, seq } });
    if (clientId === undefined) return [];
    const same = [...this.byKey].filter(([, e]) => e.clientId === clientId).map(([k]) => k);
    const dropped = same.slice(0, Math.max(0, same.length - this.maxPerClient));
    for (const k of dropped) this.byKey.delete(k);
    return dropped;
  }

  /** Is this connection alive? Marks it as just used. */
  touch(key: string): boolean {
    const e = this.byKey.get(key);
    if (!e) return false;
    this.byKey.delete(key);
    this.byKey.set(key, e);
    return true;
  }

  actor(key: string | undefined): Actor | undefined {
    return key === undefined ? undefined : this.byKey.get(key)?.actor;
  }

  remove(key: string): boolean {
    return this.byKey.delete(key);
  }
}
