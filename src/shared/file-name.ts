/** file-name.ts — a deck's title as a file name. Shared by the app's save dialog and the MCP server's exports, so one title
 *  gives one name. Replaces what Windows does not take in a file name; "" when nothing is left (the caller names it). */
export const safeName = (s: string): string => s.replace(/[\\/:*?"<>|\s\p{Cc}]+/gu, " ").trim().slice(0, 60);
