/**
 * output-folder.ts — ADR-0051 stage 3: the one folder an AI's exports go to when no `--root` was given: "SlideCraft" in the
 * user's documents folder (owner's decision, 2026-12-28). Only the entry points (cli.ts, host-main.ts) hand this to a
 * server, so nothing else, a test included, can write there. `--no-fs` turns it off.
 *
 * The documents folder is asked from the OS, not guessed: Windows moves it (OneDrive) and Linux translates its name.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { GuardError } from "./guard-errors";
import { resolveScopeRoot } from "./fs-scope";

export const OUTPUT_FOLDER = "SlideCraft";

/** XDG_DOCUMENTS_DIR of ~/.config/user-dirs.dirs ("$HOME/ドキュメント" or an absolute path), or undefined. */
export function xdgDocuments(userDirs: string, home: string): string | undefined {
  const dir = /^\s*XDG_DOCUMENTS_DIR="(.+)"\s*$/m.exec(userDirs)?.[1]?.replace(/^\$HOME(?=\/|$)/, home);
  return dir && isAbsolute(dir) ? dir : undefined;
}

/** Windows' own answer. Base64 because the console's code page would garble a Japanese folder name. */
function windowsDocuments(): string | undefined {
  const script = "[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([Environment]::GetFolderPath('MyDocuments')))";
  const exe = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  const out = execFileSync(exe, ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "ascii", timeout: 10_000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
  return Buffer.from(out.trim(), "base64").toString("utf8") || undefined;
}

export function documentsDir(platform: NodeJS.Platform = process.platform, home = homedir()): string {
  try {
    const asked =
      platform === "win32" ? windowsDocuments() : platform === "linux" ? xdgDocuments(readFileSync(join(process.env.XDG_CONFIG_HOME || join(home, ".config"), "user-dirs.dirs"), "utf8"), home) : undefined;
    if (asked) return asked;
  } catch {
    // no answer from the OS → the usual place
  }
  return join(home, "Documents");
}

/** The folder, made on first use and remembered. A folder that cannot be made (macOS asks the user first) is a modelled
 *  refusal, tried again on the next call. */
export function outputFolder(documents: () => string = documentsDir): () => string {
  let dir: string | undefined;
  return () => {
    if (dir) return dir;
    const wanted = join(documents(), OUTPUT_FOLDER);
    try {
      mkdirSync(wanted, { recursive: true });
      return (dir = resolveScopeRoot(wanted));
    } catch (e) {
      throw new GuardError(`保存先のフォルダを使えません: ${wanted}（${e instanceof Error ? e.message : String(e)}）。利用者に、このフォルダへの書き込みを許可してもらうか、--root で別のフォルダを指定してもらってください。`, "no-output-folder");
    }
  };
}
