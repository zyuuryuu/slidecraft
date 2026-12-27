/**
 * host-attach.ts — #728 (ADR-0040 D2/D3-4) + #908 (ADR-0045 D1/D3): the adapter's OWN application to a GUI host when
 * it switches from solo to forward mid-session. The AI never talked to the host, so the adapter applies on its
 * behalf with the clientInfo it remembered (from the AI's `initialize`, or from a 2026-07-28 request's `_meta`).
 *
 * What travels (the contract of the host side — host.ts handleAuth `/auth/apply`, tests/host-modern-http):
 *  - `POST /auth/apply` with `{ clientInfo }` and the application headers: `x-slidecraft-client-id` (credential
 *    file) + `x-slidecraft-client-claim` (a one-time value kept in memory only — after [許可], only this process
 *    can exchange it for the secret: D3-4 "渡す相手"); if a secret is kept for this clientInfo version, a fresh
 *    nonce (POST /auth/nonce) and the HMAC proof (host-approval.proofFor — the SAME function the host checks
 *    with, R8). The secret itself is never sent. The host answers with an attach handle (`attachId`).
 *  - then every forwarded request is ONE MCP 2026-07-28 POST carrying `x-slidecraft-attach`. The SDK's HTTP
 *    transport derives the per-request headers (Mcp-Method / Mcp-Name) from the request's `_meta` claim, which
 *    the front guarantees (adaptive-front.ts adds it for a 2025-era AI). No session, no `initialize` replay.
 */
import { randomBytes } from "crypto";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { CLIENT_CAPABILITIES_META_KEY, CLIENT_INFO_META_KEY, PROTOCOL_VERSION_META_KEY, type JSONRPCMessage } from "@modelcontextprotocol/client";
import { ATTACH_HEADER, clientInfoOf, proofFor, type ClientInfo } from "./host-approval";
import type { CredentialFile } from "./client-credentials";
import type { HostHandshake } from "./host-json";

/** Structural subset of the SDK's Transport (every SDK transport we use — stdio, Streamable HTTP, in-memory — fits it). */
export interface FrontWire {
  start(): Promise<void>;
  send(message: JSONRPCMessage): Promise<void>;
  close(): Promise<void>;
  onclose?: () => void;
  onerror?: (error: Error) => void;
  onmessage?: (message: JSONRPCMessage) => void;
  setProtocolVersion?: (version: string) => void;
}

/** What the adapter remembers about the AI — the ONE place clientInfo is taken from: the `initialize` params (2025
 *  era) or a request's `_meta` claim (2026-07-28, initParamsOfMeta). Normalized by host-approval.clientInfoOf —
 *  the host's own rule (R8) — so the pair the adapter proves is the pair the host keyed. Missing → "不明なクライアント". */
export interface InitParams {
  protocolVersion?: string;
  capabilities?: unknown;
  clientInfo: ClientInfo;
}

export function initParamsOf(params: unknown): InitParams {
  const p = (params ?? {}) as { protocolVersion?: unknown; capabilities?: unknown; clientInfo?: unknown };
  return { protocolVersion: typeof p.protocolVersion === "string" ? p.protocolVersion : undefined, capabilities: p.capabilities, clientInfo: clientInfoOf(p.clientInfo) };
}

/** #908: the MCP 2026-07-28 per-request claim of a request's params, or undefined when it carries none (2025 era). */
export function modernClaimOf(params: unknown): { protocolVersion: string; meta: Record<string, unknown> } | undefined {
  const meta = (params as { _meta?: unknown } | undefined)?._meta;
  if (!meta || typeof meta !== "object") return undefined;
  const v = (meta as Record<string, unknown>)[PROTOCOL_VERSION_META_KEY];
  return typeof v === "string" ? { protocolVersion: v, meta: meta as Record<string, unknown> } : undefined;
}

/** #908: the same InitParams, read from a 2026-07-28 request's `_meta` claim. */
export function initParamsOfMeta(meta: Record<string, unknown>): InitParams {
  return initParamsOf({ protocolVersion: meta[PROTOCOL_VERSION_META_KEY], capabilities: meta[CLIENT_CAPABILITIES_META_KEY], clientInfo: meta[CLIENT_INFO_META_KEY] });
}

/** The revision the adapter speaks to a host (ADR-0045 D3). */
export const MODERN_REVISION = "2026-07-28";

/** #908: a 2025-era AI's request, given the claim a 2026-07-28 host needs (the remembered clientInfo/capabilities).
 *  Any `_meta` the AI already set (progressToken…) is kept. */
export function withModernClaim(m: JSONRPCMessage, init: InitParams): JSONRPCMessage {
  const r = m as { params?: { _meta?: Record<string, unknown> } & Record<string, unknown> };
  const params = r.params ?? {};
  return { ...m, params: { ...params, _meta: { ...params._meta, [PROTOCOL_VERSION_META_KEY]: MODERN_REVISION, [CLIENT_INFO_META_KEY]: init.clientInfo, [CLIENT_CAPABILITIES_META_KEY]: init.capabilities ?? {} } } } as JSONRPCMessage;
}

const MODERN_ONLY_RESULT_KEYS = ["resultType", "ttlMs", "cacheScope"] as const;
const SERVER_INFO_META_KEY = "io.modelcontextprotocol/serverInfo";

/** #908: a 2026-07-28 reply, back in the 2025 shape a 2025-era AI got before (the host's session leg never sent
 *  these keys): drops resultType / ttlMs / cacheScope and the serverInfo `_meta` key (and `_meta` if then empty). */
export function toLegacyReply<T extends JSONRPCMessage>(m: T): T {
  const r = m as { result?: Record<string, unknown> };
  if (!r.result || typeof r.result !== "object") return m;
  const result: Record<string, unknown> = { ...r.result };
  for (const k of MODERN_ONLY_RESULT_KEYS) delete result[k];
  const meta = result._meta as Record<string, unknown> | undefined;
  if (meta && typeof meta === "object" && SERVER_INFO_META_KEY in meta) {
    const rest = { ...meta };
    delete rest[SERVER_INFO_META_KEY];
    if (Object.keys(rest).length) result._meta = rest;
    else delete result._meta;
  }
  return { ...m, result } as T;
}

export interface Attachment {
  host: HostHandshake;
  /** started; each send is one 2026-07-28 POST to the host. The router sets onmessage */
  wire: FrontWire;
  /** Call ONLY after a call the host admitted (adaptive-front.admittedBy): exchange the one-time claim for the
   *  secret and keep it. Done for good once the host hands the secret over (200); a 404 leaves it retryable. */
  afterAdmitted(): Promise<void>;
  /** The grant was revoked (D3-5): drop the kept secret, so the next attach applies afresh — unless another session of
   *  the same app has already been allowed again and saved a newer one (#1008). */
  forgetSecret(): void;
  close(): Promise<void>;
}

export interface AttachOptions {
  /** bound for each step of the application (nonce, apply); default 5 s */
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/** Connect to `host` as the AI described by `init`, applying for (or proving) approval. Rejects if the host does
 *  not answer — the router then stays (or goes back to) solo. */
export async function attachHost(host: HostHandshake, init: InitParams, creds: CredentialFile, opts: AttachOptions = {}): Promise<Attachment> {
  const timeoutMs = opts.timeoutMs ?? 5000;
  const doFetch = opts.fetchImpl ?? fetch;
  const auth = { authorization: `Bearer ${host.token}` };
  const post = (path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> =>
    doFetch(new URL(path, host.url), { method: "POST", headers: { ...auth, "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });

  const cred = creds.ensure();
  const info = clientInfoOf(init.clientInfo); // idempotent; guards callers that pass raw clientInfo (R8)
  const claim = randomBytes(24).toString("base64url"); // memory only (D3-4)
  const apply: Record<string, string> = { "x-slidecraft-client-id": cred.clientId, "x-slidecraft-client-claim": claim };
  if (cred.secret && cred.version === info.version) {
    const r = await post("/auth/nonce", {});
    if (!r.ok) throw new Error(`host refused a nonce (HTTP ${r.status})`);
    const { nonce } = (await r.json()) as { nonce: string };
    apply["x-slidecraft-client-nonce"] = nonce;
    apply["x-slidecraft-client-proof"] = proofFor(cred.secret, nonce, cred.clientId, info);
  }

  const r = await post("/auth/apply", { clientInfo: info }, apply);
  if (!r.ok) throw new Error(`host refused the application (HTTP ${r.status})`);
  const { attachId } = (await r.json()) as { attachId?: unknown };
  if (typeof attachId !== "string" || !attachId) throw new Error("host answered the application without an attach handle");
  const transport = new StreamableHTTPClientTransport(new URL(host.url), { requestInit: { headers: { ...auth, [ATTACH_HEADER]: attachId } }, fetch: doFetch });
  const wire: FrontWire = transport;
  await wire.start();

  // Settled for good only when the host handed the secret over (200), or when this attach PROVED a kept secret and
  // an admitted call then finds nothing to claim (approved by that proof). Any other 404 stays retryable: a claim
  // must never be written off on a call the host did not admit (#735 review — otherwise the secret is lost and the
  // next launch is locked out by proof-failed).
  const proved = "x-slidecraft-client-proof" in apply;
  let ownSecret = proved ? cred.secret : undefined; // the secret THIS attachment was approved with
  let redeemed = false;
  let inFlight: Promise<void> | undefined;
  const redeem = async (): Promise<void> => {
    try {
      const r = await post("/auth/claim", { clientId: cred.clientId, claim });
      if (!r.ok) {
        if (proved) redeemed = true;
        return;
      }
      const { secret } = (await r.json()) as { secret?: unknown };
      if (typeof secret === "string" && secret) {
        creds.saveSecret(info.version, secret);
        ownSecret = secret;
      }
      redeemed = true;
    } catch {
      /* the host went away; the next attach applies again */
    }
  };
  return {
    host,
    wire,
    afterAdmitted: () => {
      if (redeemed) return Promise.resolve();
      inFlight ??= redeem().finally(() => (inFlight = undefined));
      return inFlight;
    },
    forgetSecret: () => {
      if (ownSecret !== undefined) creds.clearSecret(ownSecret);
    },
    close: () => {
      // #1008: give the handle back. Best effort and not awaited — the host may be gone, and an exiting AI must not wait.
      void post("/auth/release", { attachId }).catch(() => {});
      return transport.close();
    },
  };
}
