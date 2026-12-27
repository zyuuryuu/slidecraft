/**
 * host-connections.ts — ADR-0047 D1 (#1008): the AI adapters' connections alive on the collab host, by attach handle.
 * Several sessions of ONE AI app share one client id (client-credentials.ts keeps one file per app), so a connection is
 * identified by its own handle, never by the client id: a second session must not displace the first.
 *
 * An adapter gives its handle back when it exits (POST /auth/release). One that is killed leaves its handle behind;
 * MAX_PER_CLIENT bounds that by dropping the least recently USED one. Dropping a live handle is harmless: the host answers
 * `authorization-expired` and the adapter applies again by itself (adaptive-front.ts). PURE (no transport).
 */
export const MAX_PER_CLIENT = 32;

export class AiConnections {
  private readonly clientOf = new Map<string, string>(); // attach handle → client id; insertion order = least recently used first

  /** Register a handle. Returns the ones dropped to stay under the per-client bound (the host forgets them too). */
  add(attachId: string, clientId: string): string[] {
    this.clientOf.set(attachId, clientId);
    const same = [...this.clientOf].filter(([, c]) => c === clientId).map(([id]) => id);
    const dropped = same.slice(0, Math.max(0, same.length - MAX_PER_CLIENT));
    for (const id of dropped) this.clientOf.delete(id);
    return dropped;
  }

  /** Is this handle alive? Marks it as just used. */
  touch(attachId: string): boolean {
    const clientId = this.clientOf.get(attachId);
    if (clientId === undefined) return false;
    this.clientOf.delete(attachId);
    this.clientOf.set(attachId, clientId);
    return true;
  }

  remove(attachId: string): boolean {
    return this.clientOf.delete(attachId);
  }
}
