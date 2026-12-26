// TRIAL ONLY (#120): build "old" (0.6.1) and "new" (0.6.2) installers, signed with keys that live only in this job.
import { execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
const win = process.platform === "win32";
const tmp = process.env.RUNNER_TEMP;
const out = "trial-out";
mkdirSync(out, { recursive: true });
const tauri = (...a) => execFileSync(process.execPath, ["node_modules/@tauri-apps/cli/tauri.js", ...a], { stdio: "inherit" });
const PW = "throwaway";
for (const k of ["good", "other"]) tauri("signer", "generate", "--ci", "-p", PW, "-w", join(tmp, `${k}.key`));
const pubkey = readFileSync(join(tmp, "good.key.pub"), "utf8").trim();
const node = win ? "src-tauri/binaries/node-x86_64-pc-windows-msvc.exe" : "src-tauri/binaries/slidecraft-node-x86_64-unknown-linux-gnu";
function build(version, bundles, hook) {
  const conf = {
    version,
    build: { beforeBuildCommand: "" },
    bundle: {
      externalBin: [win ? "binaries/node" : "binaries/slidecraft-node"],
      ...(hook ? { windows: { nsis: { installerHooks: hook } } } : {}),
    },
    plugins: { updater: { pubkey, endpoints: [], dangerousInsecureTransportProtocol: true, requireSignedVersion: true } },
  };
  writeFileSync(join(tmp, "trial.json"), JSON.stringify(conf));
  const extra = win ? [] : ["--config", "src-tauri/tauri.bundle.linux.conf.json"];
  tauri("build", "--bundles", bundles, "--config", "src-tauri/tauri.bundle.conf.json", ...extra, "--config", join(tmp, "trial.json"));
}
function collect(dir, ext, to) {
  const d = join("src-tauri/target/release/bundle", dir);
  const f = readdirSync(d).find((x) => x.endsWith(ext));
  copyFileSync(join(d, f), join(out, to));
  rmSync(join(d, f));
}
const sign = (file, version, key = "good", sig = `${file}.sig`) => {
  tauri("signer", "sign", "-f", join(tmp, `${key}.key`), "-p", PW, "--app-version", version, join(out, file));
  if (sig !== `${file}.sig`) { copyFileSync(join(out, `${file}.sig`), join(out, sig)); rmSync(join(out, `${file}.sig`)); }
};
if (win) {
  // #1038: two builds with the fixed hooks; each has its own node.exe so its hash tells which one is installed.
  for (const v of ["0.6.2", "0.6.3"]) {
    appendFileSync(node, `TRIAL-NODE-${v}`);
    build(v, "nsis");
    collect("nsis", ".exe", `fix-${v}.exe`);
  }
} else {
  build("0.6.1", "appimage"); collect("appimage", ".AppImage", "old.AppImage");
  build("0.6.2", "appimage"); collect("appimage", ".AppImage", "new.AppImage");
  sign("new.AppImage", "0.6.2");
}
console.log(readdirSync(out), existsSync(node));
