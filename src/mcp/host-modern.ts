/**
 * host-modern.ts — #907 (ADR-0045 D2): the collab host's MCP 2026-07-28 ("modern") leg. The host's `/mcp` keeps
 * its 2025-era sessions (the GUI, AI clients that connect over HTTP directly, older adapters); a POST that carries
 * the modern per-request `_meta` claim and no session is served here instead, by a fresh server per request
 * (`createMcpHandler` — building one costs ~1.2 ms, docs/design/mcp-modern-wiring.md §2).
 *
 * This file only routes and adapts Node ⇄ web requests. What the per-request server is (profile, approval key,
 * front doc) is the host's business: `build(attachId)` comes from host.ts. `legacy: "reject"` — 2025-era traffic
 * never reaches this leg (isModernPost routes it to the session leg first), so there is no second legacy server.
 *
 * #909 (ADR-0045 D4): the GUI's leg (`/gui`, GUI token only) is a second handler with its OWN event bus, so a
 * host event published for the GUI can never reach an AI's `subscriptions/listen` (ADR-0038 D3). Its servers
 * declare resource subscriptions; the events are the fixed host resources of gui-events.ts.
 */
import type { IncomingMessage, ServerResponse } from "http";
import { createMcpHandler, isLegacyRequest, type McpServer } from "@modelcontextprotocol/server";
import { toNodeHandler } from "@modelcontextprotocol/node";

import { ATTACH_HEADER } from "./host-approval";
import { guiUpdateOf, type GuiEvent } from "./gui-events";

export interface ModernLeg {
  /** Is this POST (body already parsed) a modern request? A request on an existing session never is. */
  isModernPost(req: IncomingMessage, body: unknown): Promise<boolean>;
  serve(req: IncomingMessage, res: ServerResponse, body: unknown): Promise<void>;
  close(): Promise<void>;
}

function webRequestOf(req: IncomingMessage): Request {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(", ") : v);
  return new Request(new URL(req.url ?? "/", "http://127.0.0.1"), { method: req.method, headers });
}

export function createModernLeg(build: (attachId: string | undefined) => McpServer, onerror?: (e: Error) => void): ModernLeg {
  const handler = createMcpHandler((ctx) => build(ctx.requestInfo?.headers.get(ATTACH_HEADER) ?? undefined), { legacy: "reject", onerror });
  const node = toNodeHandler(handler, { onerror });
  return {
    async isModernPost(req, body) {
      if (req.headers["mcp-session-id"] !== undefined) return false;
      // The body is passed pre-parsed: the host reads it itself (no SDK body cap — a .scft travels as base64).
      return !(await isLegacyRequest(webRequestOf(req), body));
    },
    serve: (req, res, body) => node(req, res, body),
    close: () => handler.close(),
  };
}

export interface GuiLeg {
  serve(req: IncomingMessage, res: ServerResponse, body: unknown): Promise<void>;
  /** Deliver a host event to every open GUI subscription (no-op when none is open). */
  publish(event: GuiEvent, payload: Record<string, unknown>): void;
  close(): Promise<void>;
}

export function createGuiLeg(build: () => McpServer, onerror?: (e: Error) => void): GuiLeg {
  const handler = createMcpHandler(
    () => {
      const server = build();
      server.server.registerCapabilities({ resources: { subscribe: true } }); // the listen filter honors resources only then
      return server;
    },
    { legacy: "reject", onerror },
  );
  const node = toNodeHandler(handler, { onerror });
  return {
    serve: (req, res, body) => node(req, res, body),
    publish(event, payload) {
      const { uri, params } = guiUpdateOf(event, payload);
      handler.bus.publish({ kind: "resource_updated", uri, params });
    },
    close: () => handler.close(),
  };
}
