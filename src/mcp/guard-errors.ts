/**
 * guard-errors.ts — GuardError marks a MODELED precondition failure (out-of-range index, no project
 * open, no document selected) as distinct from an unmodeled crash. The MCP server's fail() turns a
 * GuardError into a { ok:false, error, code } envelope (isError:false), so isError:true is reserved
 * for genuine crashes only — the error-contract unification (ADR-0015). Direct engine/session callers
 * still see a normal throw (GuardError extends Error), so unit tests asserting .toThrow keep working;
 * only the MCP tool envelope changes.
 */
export type GuardCode =
  | "project-not-opened"
  | "index-out-of-range"
  | "host-mode-required"
  | "document-not-selected"
  // #1008 stage 2 (ADR-0047 D2) — an AI on the collab host touches only the documents it was given:
  | "document-not-shared" // no valid permission behind this docId (one answer for every reason)
  | "document-request-pending" // request_document: the human has not chosen yet (→ call again with requestId)
  | "document-access-denied" // request_document: the human gave nothing (→ do not ask again unasked)
  | "share-code-invalid" // request_document: used, expired or unknown share code
  | "template-registry-unavailable" // list/use_template: no GUI registry injected (→ create_template)
  | "unknown-template" // use_template: the id isn't in the registry (→ list_templates)
  | "template-damaged" // new_project / use_template: the .pptx does not match its own checksums (→ take it again from the original)
  // get_slide_image (#109) — screenshots are OPTIONAL; each failure guides instead of blanking:
  | "browser-not-found" // no system Chrome/Edge and no SLIDECRAFT_BROWSER (→ install / point env)
  | "browser-launch-failed" // the resolved browser binary would not start
  | "raster-timeout" // the browser hung past the deadline (killed)
  | "raster-failed" // the browser ran but produced no screenshot (stderr excerpt in message) — also export_png / --print-png
  | "pdf-failed" // export_pdf / --print-pdf: the browser ran but printed nothing (reason in message)
  // #858 snap_mark / get_image_grid — the slide has no drawn image (or not that many) / the pixels gave no part:
  | "mark-no-image"
  | "mark-snap-failed"
  | "diagram-invalid" // export_pptx (#1093): a figure that cannot be drawn; the envelope names the slides
  | "invalid-argument" // get_deck_image/html (#522): columns / maxSlides outside 1..n; set_slide_markdown (#220): a broken ```diagram / (#764) mixed op families
  // ADR-0035 stage 1 (scoped fs output) — export_pptx / save_project:
  | "scope-violation" // filename escapes the --root scope (traversal / absolute / symlink / bad ext)
  | "no-output-folder" // an AI asked for a file without a --root scope (ADR-0051): how to get one is in the message
  | "scope-not-configured" // a filename/path was supplied but the server has no --root scope
  // ADR-0035 stage 3 (scoped fs input, #299) — open_project / new_project:
  | "scope-file-not-found" // path names no file under the --root scope
  | "ambiguous-input" // both dataBase64/templateBase64 AND path/templatePath were supplied
  | "missing-input" // neither dataBase64/templateBase64 NOR path/templatePath was supplied
  // ADR-0040 (#727) — the always-on collab host: client approval + the GUI deck's seed wait:
  | "authorization-pending" // this AI client is waiting for [許可] in the Alledito GUI (retry after allowing)
  | "authorization-denied" // the human denied it (or deny-all / too many waiting) — keep working solo
  | "authorization-expired" // ADR-0047 D1: the host no longer knows this attach handle — the adapter re-applies by itself
  | "authorization-revoked" // the human revoked it in the 協働 panel — apply again
  | "host-not-ready"; // the GUI's deck is still being loaded onto the host — retry shortly

/** The single GuardError → { ok:false, error, code } mapping (R8: one envelope shape — server.ts's
 *  fail() and the bootstrap sections share it instead of re-typing the object in two places). */
export const guardEnvelope = (e: GuardError): { ok: false; error: string; code: GuardCode } & GuardDetails => ({ ok: false as const, error: e.message, code: e.code, ...e.details });

/** Where the failure is, for an error about certain slides (0-based, like every tool). */
export interface GuardDetails { slideIndex?: number; diagramErrors?: { slideIndex: number; message: string }[] }

export class GuardError extends Error {
  // Explicit field (not a `public readonly code` parameter property): parameter properties emit
  // runtime code, which erasableSyntaxOnly (tsconfig.app/mcp) forbids (TS1294).
  readonly code: GuardCode;
  readonly details: GuardDetails;
  constructor(message: string, code: GuardCode, details: GuardDetails = {}) {
    super(message);
    this.code = code;
    this.details = details;
    this.name = "GuardError";
    // Restore the prototype chain so `instanceof GuardError` holds after transpilation.
    Object.setPrototypeOf(this, GuardError.prototype);
  }
}
