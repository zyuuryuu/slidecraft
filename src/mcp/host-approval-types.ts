/**
 * host-approval-types.ts — the shapes of client approval (#727, ADR-0040 D3), split out of host-approval.ts (R1). The
 * rules live there; importers keep taking these from host-approval.ts, which re-exports them.
 */
export interface ClientInfo {
  name: string;
  version: string;
}

/** How a connection identifies itself when it applies (read from the `initialize` request). */
export type ApplyVia =
  | { kind: "adapter"; clientId: string; claim?: string; nonce?: string; proof?: string }
  | { kind: "session"; sessionId: string };

export type ConnStatus = "approved" | "pending" | "denied" | "revoked";
/** Why a connection was denied without a dialog. `proof-failed`: its pair is ALREADY allowed but it could not
 *  prove the pair's secret — asking the human would show a look-alike (same name, version, fingerprint), and
 *  [許可] would replace the real adapter's secret. Recovery: revoke the pair in the 協働 panel, then apply. (A grant
 *  whose secret nobody fetched yet is no such case: it is asked again, #1007.) */
export type DenyReason = "proof-failed";
export type Decision = "allow" | "deny" | "deny-all";

/** A grant as the GUI persists it in the keychain. `secret` never appears in `view()`. */
export interface StoredGrant {
  name: string;
  version: string;
  clientId: string;
  secret: string;
  /** #1007: false while no adapter has fetched the secret yet — nobody can prove this grant, so a new application of the
   *  pair is asked again instead of refused. Absent = fetched (also every grant stored before this field existed). */
  claimed?: false;
}

export interface PendingView {
  requestId: string;
  name: string;
  version: string;
  /** first 8 chars of the client id (adapter) or of the mcp-session-id (session) — tells look-alikes apart */
  fingerprint: string;
  kind: ApplyVia["kind"];
}

export interface GrantView {
  /** opaque handle for revoke() */
  key: string;
  name: string;
  version: string;
  fingerprint: string;
  kind: ApplyVia["kind"];
  /** adapter grants: the full client id (not a secret — it travels in a header) so the GUI can drop that pair
   *  from the keychain on revoke */
  clientId?: string;
  /** #1007: as in StoredGrant — the GUI drops the mark from the keychain once the secret was fetched */
  claimed?: false;
}

export interface ApprovalView {
  pending: PendingView[];
  grants: GrantView[];
  denyAll: boolean;
}

/** The GUI's port onto approval + the seed handshake (GUI-only tools in approval-tools.ts; wired by host.ts). */
export interface ApprovalPort {
  view(): ApprovalView & { aiActive: boolean };
  decide(requestId: string, decision: Decision): { grant?: StoredGrant };
  loadGrants(grants: StoredGrant[]): void;
  revoke(key: string): boolean;
  reportSeed(state: "pending" | "done" | "failed", error?: string): void;
}
