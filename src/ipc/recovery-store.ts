/**
 * recovery-store.ts — copies of unsaved documents, kept in the app's own folder while they are unsaved, so that a crash, a
 * power cut or a Windows restart does not take the work with it. Desktop only (every function does nothing in a browser).
 *
 * One copy = `<document>-<time>.scft` + a small `.json` beside it (its name and the file it came from). A new copy is
 * written completely before the one it replaces is removed: a crash in the middle of a write leaves the older one.
 */
import { runningInTauri } from "./commands";

const DIR = "recovery";
const COPY = /^(.+)-(\d+)\.scft$/;

export interface CopyInfo { title: string; filePath: string | null }
export interface RecoveryCopy extends CopyInfo {
  /** the document it belongs to */
  id: string;
  /** when it was written (ms) */
  at: number;
  /** its file name */
  file: string;
}

async function fsApi() {
  const fs = await import("@tauri-apps/plugin-fs");
  return { fs, base: { baseDir: fs.BaseDirectory.AppLocalData } };
}
const infoOf = (file: string): string => file.replace(/\.scft$/, ".json");

const live = new Set<string>(); // the copies of the documents open now
let ended = false; // the app is closing on purpose: nothing may be written after the clean-up
let queue: Promise<unknown> = Promise.resolve();
/** One file operation at a time, in order. */
function inOrder<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => {});
  return run;
}

async function removeFile(file: string): Promise<void> {
  live.delete(file);
  const { fs, base } = await fsApi();
  for (const f of [file, infoOf(file)]) await fs.remove(`${DIR}/${f}`, base).catch(() => {}); // already gone is fine
}

/** The newest finished copy of each document, oldest document first. What a crash left half-way (a copy without its
 *  .json, or the one it was about to replace) is removed; a copy that is all there is of a document stays, finished or not. */
export function listCopies(): Promise<RecoveryCopy[]> {
  return inOrder(async () => {
    if (!runningInTauri()) return [];
    const { fs, base } = await fsApi();
    if (!(await fs.exists(DIR, base))) return [];
    const byDocument = new Map<string, (RecoveryCopy & { finished: boolean })[]>();
    for (const { name: file } of await fs.readDir(DIR, base)) {
      const m = COPY.exec(file);
      if (!m) continue;
      let info: CopyInfo = { title: "", filePath: null };
      let finished = false;
      try {
        const v = JSON.parse(await fs.readTextFile(`${DIR}/${infoOf(file)}`, base)) as Partial<CopyInfo>;
        info = { title: typeof v.title === "string" ? v.title : "", filePath: typeof v.filePath === "string" ? v.filePath : null };
        finished = true;
      } catch { /* cut off, or its name is lost */ }
      byDocument.set(m[1], [...(byDocument.get(m[1]) ?? []), { id: m[1], at: Number(m[2]), file, ...info, finished }]);
    }
    const kept: RecoveryCopy[] = [];
    for (const all of byDocument.values()) {
      const [{ finished, ...best }, ...rest] = all.sort((a, b) => Number(b.finished) - Number(a.finished) || b.at - a.at);
      kept.push(best);
      if (finished) for (const c of rest) await removeFile(c.file);
    }
    return kept.sort((a, b) => a.at - b.at);
  });
}

export async function readCopy(file: string): Promise<Uint8Array> {
  const { fs, base } = await fsApi();
  return fs.readFile(`${DIR}/${file}`, base);
}

/** Write a new copy of a document, then remove the one it replaces. Resolves with the new file, or null if nothing was written. */
export function writeCopy(id: string, bytes: Uint8Array, info: CopyInfo, replaces: string | undefined): Promise<string | null> {
  return inOrder(async () => {
    if (ended || !runningInTauri()) return null;
    const { fs, base } = await fsApi();
    await fs.mkdir(DIR, { ...base, recursive: true });
    const file = `${id}-${Date.now()}.scft`;
    await fs.writeFile(`${DIR}/${file}`, bytes, base);
    await fs.writeTextFile(`${DIR}/${infoOf(file)}`, JSON.stringify(info), base); // last: a copy that has it is complete
    live.add(file);
    if (replaces && replaces !== file) await removeFile(replaces);
    return file;
  });
}

export function removeCopy(file: string): Promise<void> {
  return inOrder(async () => { if (runningInTauri()) await removeFile(file); });
}

/** A copy from the last session whose document is open again. */
export const adoptCopy = (file: string): void => void live.add(file);

/** The app is closing and every document was saved or given up: their copies go. Ones still being offered stay. */
export function endRecovery(): Promise<void> {
  ended = true;
  return inOrder(async () => { for (const f of [...live]) await removeFile(f); });
}

/** Tests only. */
export function resetRecoveryForTest(): void { ended = false; live.clear(); }
