//! claude_register.rs — the pieces the one-click registration (#530, all AI apps since #979: ai_app_register.rs)
//! shares: the server argv, the `claude mcp add` arguments, the search for an app's command, the child's PATH, and the
//! captured child run (also used by mcp_doctor.rs and print_pdf.rs).
//!
//! The server argv comes from the SAME install facts as the copy path (`collab::install_info`, i.e.
//! `mcp_install_info`), and its rule is locked against the TS copy snippet by a shared fixture
//! (tests/fixtures/mcp-server-argv.json, R8).
//!
//! `--scope user` is fixed: the default (`local`) is keyed to the cwd, and a GUI's cwd is wherever the OS
//! launched it from — registering there would land in a project the user never meant.

use std::ffi::OsString;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
/// CREATE_NO_WINDOW — `claude.cmd` runs under cmd.exe and `claude.exe` is a console app; neither may flash a
/// console window over the GUI.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// The MCP server name the registration writes (same as the copy snippet).
pub(crate) const SERVER_NAME: &str = "alledito";
/// The launcher the installers put on PATH (ADR-0038 D5 / #519).
const LAUNCHER: &str = "alledito-mcp";
/// What 0.6.0 and earlier wrote, when the app was called SlideCraft (ADR-0055). The installers still ship that launcher.
pub(crate) const OLD_SERVER_NAME: &str = "slidecraft";
pub(crate) const OLD_LAUNCHER: &str = "slidecraft-mcp";
/// `claude mcp add` returns in ~1s; a hang (e.g. an unexpected prompt) must not leave the UI spinning.
pub(crate) const RUN_TIMEOUT: Duration = Duration::from_secs(60);
/// Cap on each of stdout/stderr shown in the panel (the tail is replaced by a marker, never silently cut).
const OUTPUT_CAP: usize = 16 * 1024;

/// What a registration points the MCP client at. Launcher on PATH → the one word; otherwise the bundled
/// node + cli.cjs real paths. Mirrors TS `serverArgv` (collab-panel-snippets.ts) — locked by the fixture.
pub fn server_argv(launcher_on_path: bool, node_path: &str, cli_path: &str) -> Vec<String> {
    if launcher_on_path {
        vec![LAUNCHER.to_string()]
    } else {
        vec![node_path.to_string(), cli_path.to_string()]
    }
}

/// The full argument list given to `claude` (program excluded). `--scope user` is fixed (module doc).
pub fn register_args(server: &[String]) -> Vec<String> {
    let mut args: Vec<String> = ["mcp", "add", "--scope", "user", SERVER_NAME, "--"]
        .iter()
        .map(|s| s.to_string())
        .collect();
    args.extend(server.iter().cloned());
    args
}

/// File names that count as the Claude Code CLI. Windows: the native installer's `claude.exe` first, then
/// npm's `claude.cmd` (spawnable directly — Rust's std runs `.cmd` via cmd.exe with argument escaping; no
/// `cmd /c` of our own, confirmed on a Windows 11 install in PR #529). POSIX: `claude`.
pub(crate) fn claude_candidates(windows: bool) -> &'static [&'static str] {
    if windows {
        &["claude.exe", "claude.cmd"]
    } else {
        &["claude"]
    }
}

/// Install locations of Claude Code and GitHub Copilot CLI that a GUI-launched process's PATH commonly lacks (a Finder/Explorer
/// launch does not inherit the interactive shell's PATH — the same gap #519 hit for the launcher).
/// Appended AFTER the process PATH, so the user's own PATH order still wins.
pub(crate) fn cli_extra_dirs(windows: bool, home: Option<&Path>, appdata: Option<&Path>, localappdata: Option<&Path>) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if windows {
        if let Some(h) = home {
            dirs.push(h.join(".local").join("bin")); // native installer
        }
        if let Some(a) = appdata {
            dirs.push(a.join("npm")); // npm -g
        }
        if let Some(l) = localappdata {
            dirs.push(l.join("Microsoft").join("WinGet").join("Links")); // winget (GitHub Copilot CLI)
        }
    } else {
        if let Some(h) = home {
            dirs.push(h.join(".local").join("bin")); // native installer
            dirs.push(h.join(".claude").join("local")); // legacy local install
        }
        for d in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"] {
            dirs.push(PathBuf::from(d));
        }
    }
    dirs
}

/// `%LOCALAPPDATA%\Microsoft\WindowsApps` holds launch aliases of Store-style apps, and some Claude Desktop versions put
/// a `Claude.exe` there: that is the chat app, not the CLI. No Claude Code installer uses the folder, so the search for
/// `claude` skips it.
pub(crate) fn is_app_alias_dir(dir: &Path) -> bool {
    let mut tail = dir.components().rev().map(|c| c.as_os_str().to_string_lossy().to_lowercase());
    tail.next().as_deref() == Some("windowsapps") && tail.next().as_deref() == Some("microsoft")
}

/// The Claude Code that Claude Desktop keeps for its own Code tab (#1005): `<data folder>/claude-code/<version>/…`, not
/// on PATH and moved on every update, so it is looked up each time. The newest version whose program is there wins
/// (2.1.10 is newer than 2.1.9). macOS versions may have one more folder level (a build id) above claude.app.
pub(crate) fn bundled_claude(desktop_dir: &Path, windows: bool, macos: bool) -> Option<PathBuf> {
    let program: PathBuf = if windows {
        "claude.exe".into()
    } else if macos {
        ["claude.app", "Contents", "MacOS", "claude"].iter().collect()
    } else {
        "claude".into()
    };
    let subdirs = |d: &Path| -> Vec<PathBuf> { std::fs::read_dir(d).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect() };
    let version = |p: &Path| -> Option<Vec<u64>> { p.file_name()?.to_str()?.split('.').map(|n| n.parse().ok()).collect() };
    let mut versions: Vec<(Vec<u64>, PathBuf)> = subdirs(&desktop_dir.join("claude-code")).into_iter().filter_map(|p| Some((version(&p)?, p))).collect();
    versions.sort();
    versions.into_iter().rev().find_map(|(_, dir)| {
        let mut dirs = vec![dir.clone()];
        if macos {
            let mut builds = subdirs(&dir);
            builds.sort();
            dirs.extend(builds);
        }
        dirs.into_iter().map(|d| d.join(&program)).find(|p| p.is_file())
    })
}

/// First `dir/name` that exists, dirs in order and names in candidate order within each dir.
/// `is_file` is injected so the search is unit-testable without touching the disk.
pub(crate) fn find_in_dirs(dirs: &[PathBuf], names: &[&str], is_file: impl Fn(&Path) -> bool) -> Option<PathBuf> {
    dirs.iter()
        .flat_map(|d| names.iter().map(move |n| d.join(n)))
        .find(|p| is_file(p))
}

/// The PATH handed to `claude`: the process PATH, then the directory `claude` was found in, then the extra
/// dirs — deduplicated, order kept. npm's `claude` is `#!/usr/bin/env node`, so without its own directory a
/// Finder-launched GUI would get "env: node: No such file or directory". `None` = keep the inherited PATH
/// (a directory name that cannot be joined into PATH is left out by the OS rules, so we do not guess).
pub(crate) fn child_path(inherited: &[PathBuf], claude_dir: Option<&Path>, extra: &[PathBuf]) -> Option<OsString> {
    let mut all: Vec<PathBuf> = Vec::new();
    for d in inherited.iter().map(PathBuf::as_path).chain(claude_dir).chain(extra.iter().map(PathBuf::as_path)) {
        if !all.iter().any(|x| x == d) {
            all.push(d.to_path_buf());
        }
    }
    std::env::join_paths(all).ok()
}

/// A finished (or timed-out) child: exit code + both streams.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Captured {
    /// `None` = killed by a signal or by the timeout.
    pub exit_code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub timed_out: bool,
}

/// Run `cmd` with no stdin and both streams captured and capped, killing it after `timeout`. No console window on
/// Windows. `Err` = it could not be spawned or waited on (the OS error text). Shared by the one-click register
/// and the 接続テスト (mcp_doctor.rs, #517) so both report a child the same way.
pub(crate) fn run_captured(cmd: Command, timeout: Duration) -> Result<Captured, String> {
    let c = run_piped(cmd, timeout, None)?;
    Ok(Captured { stdout: cap_output(&c.stdout), stderr: cap_output(&c.stderr), ..c })
}

/// `run_captured` without the cap, optionally feeding `input` to stdin (print_pdf.rs moves whole documents through it).
pub(crate) fn run_piped(mut cmd: Command, timeout: Duration, input: Option<Vec<u8>>) -> Result<Captured, String> {
    cmd.stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() }).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    if let (Some(mut stdin), Some(bytes)) = (child.stdin.take(), input) {
        // On its own thread (a full pipe must never block the wait below); a child that stops reading is not an error.
        std::thread::spawn(move || {
            let _ = stdin.write_all(&bytes);
        });
    }
    let out = child.stdout.take().map(drain);
    let err = child.stderr.take().map(drain);
    let deadline = Instant::now() + timeout;
    let (status, timed_out) = loop {
        match child.try_wait() {
            Ok(Some(s)) => break (Some(s), false),
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(50)),
            Ok(None) => {
                let _ = child.kill();
                break (child.wait().ok(), true);
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(e.to_string());
            }
        }
    };
    let collect = |h: Option<std::thread::JoinHandle<String>>| h.and_then(|h| h.join().ok()).unwrap_or_default();
    Ok(Captured {
        exit_code: if timed_out { None } else { status.and_then(|s| s.code()) },
        stdout: collect(out),
        stderr: collect(err),
        timed_out,
    })
}

/// Read a child pipe to the end on its own thread (a full pipe must never block the child).
fn drain<R: Read + Send + 'static>(mut r: R) -> std::thread::JoinHandle<String> {
    std::thread::spawn(move || {
        let mut buf = Vec::new();
        let _ = r.read_to_end(&mut buf);
        String::from_utf8_lossy(&buf).into_owned()
    })
}

/// Keep at most OUTPUT_CAP bytes (on a char boundary) and SAY that the rest was cut.
fn cap_output(s: &str) -> String {
    if s.len() <= OUTPUT_CAP {
        return s.to_string();
    }
    let mut end = OUTPUT_CAP;
    while !s.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}\n…（{} バイト省略）", &s[..end], s.len() - end)
}

#[cfg(test)]
#[path = "claude_register_tests.rs"]
mod tests;
