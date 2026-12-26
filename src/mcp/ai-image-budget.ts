/**
 * ai-image-budget.ts — what an image costs the AI that reads it (ADR-0043). Numbers and formula:
 * https://platform.claude.com/docs/en/build-with-claude/vision (checked 2026-12-26).
 */

/** The largest image every current Claude model reads as sent (the "standard" tier; Claude 4.7 and later allow
 *  2,576 px / 4,784 tokens). A larger one is downscaled before the model sees it, so its extra pixels are lost. */
export const IMAGE_LIMIT = { edge: 1568, tokens: 1568 } as const;

/** One token per started 28×28 px patch. */
export function imageTokens(width: number, height: number): number {
  return Math.ceil(width / 28) * Math.ceil(height / 28);
}

export function fitsImageLimit(width: number, height: number): boolean {
  return Math.max(width, height) <= IMAGE_LIMIT.edge && imageTokens(width, height) <= IMAGE_LIMIT.tokens;
}
