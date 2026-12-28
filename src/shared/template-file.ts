/**
 * template-file.ts — which files are accepted as a template, and the template's name taken from the file name (#1092).
 * Shared by the app and the MCP server. A .potx is the same package as a .pptx; only the declared kind of its main part
 * differs, and the export corrects that (placeholder-filler).
 */
export const TEMPLATE_EXTS = ["pptx", "potx"] as const;

const EXT = new RegExp(`\\.(?:${TEMPLATE_EXTS.join("|")})$`, "i");

export const isTemplateFile = (filename: string): boolean => EXT.test(filename);
export const stripTemplateExt = (filename: string): string => filename.replace(EXT, "");
