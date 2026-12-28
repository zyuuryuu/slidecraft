//! collab.rs — P2.3 sidecar lifecycle. The GUI hosts collaboration by spawning the Node collab
//! listener (dist/mcp/host.cjs) as a CHILD process that Rust OWNS: it captures the child's
//! `SLIDECRAFT_READY {url,token,guiToken}` stdout handshake, keeps the handle in managed state, and KILLs it
//! on app exit. A `std::process::Child` is NOT auto-reaped (Windows would orphan node otherwise), so
//! `reap()` is wired to the run-loop. Rust never touches the DeckIR — it only supervises the process
//! and hands {url,token,guiToken} to the webview, which connects as an equal MCP client (collab-client.ts).
//! #730: `guiToken` (the GUI-only bearer) arrives ONLY on that private pipe; Rust passes it to the
//! webview and never logs it, writes it to host.json, or puts it on a command line.
//! #727 (ADR-0040 D1): the webview starts the host at app launch, so `start_collab` runs OFF the Tauri core
//! thread (a blocking worker) and a second concurrent call waits for the first instead of spawning twice. The
//! sidecar is told only its port + host.json path — never a bind address (it listens on 127.0.0.1 only).

use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::Manager;

#[cfg(windows)]
use std::os::windows::process::CommandExt;
/// CREATE_NO_WINDOW — keep node.exe (a console app) from flashing a console window off the GUI app.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const READY_PREFIX: &str = "SLIDECRAFT_READY ";
/// Generous cap; in practice node prints READY in ~1s, or the pipe closes instantly on a crash.
const READY_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Clone, Serialize)]
pub struct CollabInfo {
    pub url: String,
    pub token: String,
    /// #730: the GUI-only bearer (makes the webview's connection the GUI). No `Debug` derive on purpose.
    #[serde(rename = "guiToken")]
    pub gui_token: String,
    #[serde(rename = "hostJsonPath")]
    pub host_json_path: String,
}

#[derive(Deserialize)]
struct ReadyLine {
    url: String,
    token: String,
    #[serde(rename = "guiToken")]
    gui_token: String,
}

/// Parse the JSON after READY_PREFIX (contract: src/mcp/host-handshake.ts). A line missing any field —
/// including `guiToken` (#730) — is an error, never a half-built handshake. The error text is serde's
/// (field names / positions), which does not echo token values.
fn parse_ready(json: &str) -> Result<ReadyLine, String> {
    serde_json::from_str(json).map_err(|e| format!("READY の解析に失敗しました: {e}"))
}

#[derive(Default)]
pub struct CollabState {
    child: Mutex<Option<Child>>,
    info: Mutex<Option<CollabInfo>>,
    /// #727: held for a whole start, so the launch-time auto start and a user's 再開 never spawn two sidecars.
    starting: Mutex<()>,
}

/// The sidecar's whole environment contract (#727): an ephemeral port, where to write host.json, and to end with us. There is
/// deliberately NO bind-address variable — the host is loopback-only (src/mcp/host-options.ts), and nothing
/// the GUI passes can move it to 0.0.0.0 / a LAN address.
fn sidecar_env(host_json: &std::path::Path) -> Vec<(&'static str, std::ffi::OsString)> {
    vec![
        ("SLIDECRAFT_PORT", "0".into()), // ephemeral → no port conflicts; the real url comes via READY
        ("SLIDECRAFT_HOST_JSON", host_json.as_os_str().to_owned()),
        ("SLIDECRAFT_EXIT_WITH_STDIN", "1".into()), // the host ends when our end of its stdin closes (host-main.ts)
    ]
}

/// Locate a bundled MCP file (`host.cjs` / `cli.cjs`). Dev (`debug_assertions`): the repo build output
/// relative to this crate — resource resolution is unreliable under `tauri dev`. Release: bundled at
/// the resource root via tauri.bundle.conf `bundle.resources` (`"../dist/mcp/<name>" → "<name>"`).
fn resolve_bundled(app: &tauri::AppHandle, name: &str) -> Result<std::path::PathBuf, String> {
    #[cfg(debug_assertions)]
    {
        let _ = app; // CARGO_MANIFEST_DIR = .../src-tauri ; the built bundle lives at ../dist/mcp
        Ok(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../dist/mcp").join(name))
    }
    #[cfg(not(debug_assertions))]
    {
        app.path()
            .resolve(name, tauri::path::BaseDirectory::Resource)
            .map_err(|e| e.to_string())
    }
}

/// Locate the host.cjs sidecar bundle. `SLIDECRAFT_HOST_CJS` overrides everything (escape hatch).
fn resolve_host_cjs(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    if let Ok(p) = std::env::var("SLIDECRAFT_HOST_CJS") {
        return Ok(std::path::PathBuf::from(p));
    }
    resolve_bundled(app, "host.cjs")
}

/// What the 協働 panel needs to write a registration that actually runs on THIS install (#520):
/// the OS (quoting rules), whether the `slidecraft-mcp` launcher is reachable from a shell, and the
/// real paths of the bundled node + cli.cjs as the fallback. Read-only — nothing is executed or written.
#[derive(Clone, Serialize)]
pub struct McpInstallInfo {
    /// `std::env::consts::OS`: "windows" | "macos" | "linux" (anything else is treated as POSIX by the UI).
    pub os: &'static str,
    #[serde(rename = "launcherOnPath")]
    pub launcher_on_path: bool,
    #[serde(rename = "nodePath")]
    pub node_path: String,
    #[serde(rename = "cliPath")]
    pub cli_path: String,
}

/// Is `slidecraft-mcp` resolvable from the user's shell? Checked against this process's PATH plus the
/// well-known bin dirs the installers write to (Homebrew's prefix on macOS — a Finder-launched GUI
/// inherits a minimal PATH that lacks it — and /usr/bin for deb/rpm, #519). A heuristic by design:
/// the GUI cannot observe the user's interactive shell, so a miss only means "show the real paths",
/// which work everywhere.
fn launcher_on_path() -> bool {
    let names = launcher_candidates(cfg!(windows));
    let mut dirs: Vec<std::path::PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    if !cfg!(windows) {
        for d in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"] {
            dirs.push(std::path::PathBuf::from(d));
        }
    }
    dirs.iter().any(|d| names.iter().any(|n| d.join(n).is_file()))
}

/// File names that count as "the launcher" when probing PATH dirs. Windows: ONLY `slidecraft-mcp.cmd` —
/// the extension-less POSIX sh file is no longer bundled there (#537), and an extension-less match would
/// be a file Windows cannot execute anyway. Pure so both branches are unit-testable on any host.
fn launcher_candidates(windows: bool) -> &'static [&'static str] {
    if windows {
        &["slidecraft-mcp.cmd"]
    } else {
        &["slidecraft-mcp"]
    }
}

/// A path as the user should SEE it in a registration command (#538). `BaseDirectory::Resource` is
/// rooted at a canonicalized exe path on Windows, so cli.cjs comes back as `\\?\C:\…` (extended-length
/// form) while `resolve_node()` (plain `current_exe()`) does not. `dunce::simplified` strips the `\\?\`
/// prefix only when the plain form means the same file; on non-Windows hosts it is a pass-through.
pub(crate) fn display_path(p: &std::path::Path) -> String {
    dunce::simplified(p).to_string_lossy().into_owned()
}

#[tauri::command]
pub fn mcp_install_info(app: tauri::AppHandle) -> Result<McpInstallInfo, String> {
    install_info(&app)
}

/// The ONE resolution of the install facts: the copy snippet (`mcp_install_info`) and the one-click register
/// (claude_register.rs, #530) both read it, so they can never point at different servers (R8).
pub(crate) fn install_info(app: &tauri::AppHandle) -> Result<McpInstallInfo, String> {
    let cli = resolve_bundled(app, "cli.cjs")?;
    Ok(McpInstallInfo {
        os: std::env::consts::OS,
        launcher_on_path: launcher_on_path(),
        node_path: display_path(&resolve_node()),
        cli_path: display_path(&cli),
    })
}

/// File name of the bundled Node externalBin as installed next to the main exe (Tauri strips the
/// `-<target-triple>` suffix). Linux ships it as `slidecraft-node` so the .deb/.rpm never claim
/// /usr/bin/node, which the distro `nodejs` package owns (#527); the name must agree with
/// scripts/node-sidecar.mjs and tauri.bundle.linux.conf.json (tests/linux-node-sidecar.test.ts).
#[cfg_attr(debug_assertions, allow(dead_code))]
fn node_sidecar_file_name() -> &'static str {
    if cfg!(windows) {
        "node.exe"
    } else if cfg!(target_os = "linux") {
        "slidecraft-node"
    } else {
        "node"
    }
}

/// Resolve the `node` runtime. Dev: from PATH. Release: the bundled externalBin sits next to the main
/// exe (`node_sidecar_file_name`), staged by scripts/stage-node.mjs. Falls back to PATH if
/// current_exe() is somehow unavailable.
fn resolve_node() -> std::path::PathBuf {
    #[cfg(debug_assertions)]
    {
        std::path::PathBuf::from("node")
    }
    #[cfg(not(debug_assertions))]
    {
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.join(node_sidecar_file_name())))
            .unwrap_or_else(|| std::path::PathBuf::from("node"))
    }
}

/// Spawn the collab sidecar and return its handshake. Idempotent: a live sidecar returns its
/// existing {url,token}. #727: async — the wait for READY (~1s normally, up to READY_TIMEOUT on a hang) runs
/// on a blocking worker, so the app's launch and other Rust IPC calls are never held up by it.
#[tauri::command]
pub async fn start_collab(app: tauri::AppHandle) -> Result<CollabInfo, String> {
    tauri::async_runtime::spawn_blocking(move || start_collab_blocking(&app))
        .await
        .map_err(|e| format!("collab ホストの起動処理が中断されました: {e}"))?
}

fn start_collab_blocking(app: &tauri::AppHandle) -> Result<CollabInfo, String> {
    let state = app.state::<CollabState>();
    let _one_at_a_time = state.starting.lock().unwrap_or_else(|e| e.into_inner());
    // Already running? hand back the live handshake. Otherwise reap a dead child and respawn.
    {
        let mut guard = state.child.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(c) = guard.as_mut() {
            match c.try_wait() {
                Ok(None) => {
                    if let Some(info) = state.info.lock().unwrap_or_else(|e| e.into_inner()).clone() {
                        return Ok(info);
                    }
                }
                _ => {
                    let _ = c.kill();
                    let _ = c.wait();
                    *guard = None;
                }
            }
        }
    }

    let host_cjs = resolve_host_cjs(app)?;
    if !host_cjs.exists() {
        return Err(format!(
            "collab サイドカーが見つかりません: {}（先に `npm run build:host` を実行してください）",
            host_cjs.display()
        ));
    }

    // host.json under app-local-data — the discovery file for an external AI (`claude mcp add`).
    let data_dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
    let host_json = data_dir.join("host.json");

    let mut cmd = Command::new(resolve_node());
    cmd.arg(&host_cjs)
        .envs(sidecar_env(&host_json))
        .stdin(Stdio::piped()) // never written to: `Child` keeps it open for as long as this app lives, even if it crashes
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit()); // host logs flow to the dev console for debugging
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("collab サイドカー(node)の起動に失敗しました: {e}"))?;

    // Drain stdout on a thread; forward the first READY line over a channel (and keep draining so a
    // full pipe never blocks the child).
    let stdout = match child.stdout.take() {
        Some(s) => s,
        None => {
            let _ = child.kill();
            let _ = child.wait();
            return Err("子プロセスの stdout を取得できませんでした".into());
        }
    };
    let (tx, rx) = mpsc::channel::<String>();
    std::thread::spawn(move || {
        let reader = BufReader::new(stdout);
        let mut sent = false;
        for line in reader.lines() {
            let l = match line {
                Ok(l) => l,
                Err(_) => break,
            };
            if !sent {
                if let Some(rest) = l.strip_prefix(READY_PREFIX) {
                    let _ = tx.send(rest.to_string());
                    sent = true;
                }
            }
        }
    });

    // recv_timeout returns Err on either timeout OR a closed pipe (child crashed) — reap + report.
    let ready = match rx.recv_timeout(READY_TIMEOUT) {
        Ok(j) => j,
        Err(_) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err("collab ホストが起動しませんでした（READY を受信できず・host.cjs の stderr を確認してください）".into());
        }
    };

    let parsed = match parse_ready(&ready) {
        Ok(p) => p,
        Err(e) => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(e);
        }
    };
    let info = CollabInfo {
        url: parsed.url,
        token: parsed.token,
        gui_token: parsed.gui_token,
        host_json_path: host_json.to_string_lossy().to_string(),
    };

    *state.child.lock().unwrap_or_else(|e| e.into_inner()) = Some(child);
    *state.info.lock().unwrap_or_else(|e| e.into_inner()) = Some(info.clone());
    Ok(info)
}

#[tauri::command]
pub fn stop_collab(state: tauri::State<'_, CollabState>) -> Result<(), String> {
    if let Some(mut child) = state.child.lock().unwrap_or_else(|e| e.into_inner()).take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    clear_host_json(&state);
    Ok(())
}

/// Kill the sidecar on app exit (wired to RunEvent::ExitRequested / Exit). Safe to call repeatedly.
pub fn reap(app: &tauri::AppHandle) {
    let state = app.state::<CollabState>();
    if let Some(mut child) = state.child.lock().unwrap_or_else(|e| e.into_inner()).take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    clear_host_json(&state);
}

/// Remove the handshake file. On Windows kill() = TerminateProcess (no signal), so the sidecar's
/// SIGTERM handler that would clear host.json never runs — Rust clears it so no stale 0600 token
/// file lingers with a dead pid after every quit/stop.
fn clear_host_json(state: &CollabState) {
    if let Some(info) = state.info.lock().unwrap_or_else(|e| e.into_inner()).take() {
        let _ = std::fs::remove_file(&info.host_json_path);
    }
}

#[cfg(test)]
mod tests {
    use super::{display_path, launcher_candidates, parse_ready, sidecar_env};
    use std::path::Path;

    // #727 (統括補記 2026-11-23) — the sidecar is told its port and host.json path ONLY. No variable that could
    // move its bind address exists in the contract (the host is 127.0.0.1-only; host-options.ts refuses others).
    #[test]
    fn sidecar_env_carries_no_bind_address() {
        let env = sidecar_env(Path::new("/tmp/x/host.json"));
        let keys: Vec<&str> = env.iter().map(|(k, _)| *k).collect();
        assert_eq!(keys, ["SLIDECRAFT_PORT", "SLIDECRAFT_HOST_JSON", "SLIDECRAFT_EXIT_WITH_STDIN"]);
        assert_eq!(env[0].1, "0");
    }

    // #730 — the READY contract carries the GUI-only token; a line without it is rejected (the webview
    // would otherwise connect as an AI and silently lose its GUI powers).
    #[test]
    fn parse_ready_reads_the_gui_token() {
        let r = parse_ready(r#"{"url":"http://127.0.0.1:1/mcp","token":"s","guiToken":"g"}"#).unwrap();
        assert_eq!((r.url.as_str(), r.token.as_str(), r.gui_token.as_str()), ("http://127.0.0.1:1/mcp", "s", "g"));
    }

    #[test]
    fn parse_ready_rejects_a_line_without_the_gui_token() {
        let e = parse_ready(r#"{"url":"u","token":"secret-shared"}"#).err().unwrap();
        assert!(e.contains("guiToken"), "{e}");
        assert!(!e.contains("secret-shared"), "the error must not echo a token: {e}");
    }

    // #537 — the Windows probe must accept ONLY the .cmd: an extension-less `slidecraft-mcp` on a Windows
    // PATH dir is the (no longer bundled) sh file, which Windows cannot run.
    #[test]
    fn windows_launcher_candidates_is_only_the_cmd() {
        assert_eq!(launcher_candidates(true), ["slidecraft-mcp.cmd"]);
    }

    #[test]
    fn posix_launcher_candidates_is_the_plain_name() {
        assert_eq!(launcher_candidates(false), ["slidecraft-mcp"]);
    }

    #[test]
    fn launcher_on_path_uses_the_candidates_for_this_host() {
        // Agreement (R8): the wiring passes cfg!(windows); a Windows build must never see the sh name.
        let names = launcher_candidates(cfg!(windows));
        assert_eq!(names.contains(&"slidecraft-mcp"), !cfg!(windows));
        assert_eq!(names.contains(&"slidecraft-mcp.cmd"), cfg!(windows));
    }

    // #538 — display_path strips the `\\?\` extended-length prefix on Windows and is a pass-through
    // everywhere else (the input is reproduced byte for byte).
    #[test]
    fn display_path_keeps_a_plain_path_unchanged() {
        for p in ["C:\\Program Files\\SlideCraft\\node.exe", "/Applications/SlideCraft.app/Contents/Resources/cli.cjs", "relative/cli.cjs"] {
            assert_eq!(display_path(Path::new(p)), p);
        }
    }

    #[cfg(windows)]
    #[test]
    fn display_path_strips_the_extended_length_prefix_on_windows() {
        assert_eq!(display_path(Path::new(r"\\?\C:\x\cli.cjs")), r"C:\x\cli.cjs");
        assert_eq!(display_path(Path::new(r"\\?\C:\Program Files\SlideCraft\cli.cjs")), r"C:\Program Files\SlideCraft\cli.cjs");
        // A verbatim UNC share is NOT a drive path — dunce (is_safe_to_strip_unc: VerbatimDisk only) leaves
        // it untouched rather than guessing; node accepts the verbatim form, so this stays correct, just long.
        assert_eq!(display_path(Path::new(r"\\?\UNC\srv\share\cli.cjs")), r"\\?\UNC\srv\share\cli.cjs");
    }

    #[cfg(not(windows))]
    #[test]
    fn display_path_is_a_pass_through_off_windows() {
        // On POSIX `\\?\C:\x\cli.cjs` is just a relative file name with backslashes — nothing to strip.
        assert_eq!(display_path(Path::new(r"\\?\C:\x\cli.cjs")), r"\\?\C:\x\cli.cjs");
    }
}
