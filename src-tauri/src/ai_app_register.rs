//! ai_app_register.rs — #979: find the AI apps on this PC, and register Alledito with the one the user confirmed —
//! no copy and paste. `ai_app_plans` is read-only (what is installed, already registered, and exactly what a click
//! would run or write); `register_ai_app` re-plans and does it. The webview passes only WHICH app (an enum): the
//! commands, paths and entries are built here from the same install facts as the copy text (R8).
//!
//! What is written is always the stdio server (`collab::install_info` → `server_argv`), never a URL or a token.
//! Per app (formats checked against the vendors' docs, 2026-12-25):
//!  - Claude Code: `claude mcp add --scope user` (it owns ~/.claude.json). Without a `claude` command, the Claude Code
//!    inside Claude Desktop runs the same command (#1005): it reads the same ~/.claude.json.
//!  - Claude Desktop: claude_desktop_config.json; needs a restart. On Windows an MSIX install reads its own redirected
//!    copy under %LOCALAPPDATA%\Packages\Claude_*\LocalCache\Roaming, so that one is used when it is there.
//!  - GitHub Copilot CLI: `copilot mcp add`. VS Code's Copilot reads the same file ($COPILOT_HOME or ~/.copilot,
//!    mcp-config.json), so VS Code gets the entry written there.
//!  - Cursor (Grok Build): ~/.cursor/mcp.json.
//!
//! File edits: after the confirm, every other item kept byte for byte (mcp_json_entry.rs), a backup next to the file,
//! written through a temp file + rename. A file we cannot read is left alone and the panel falls back to copying.

use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::claude_register::{
    bundled_claude, child_path, claude_candidates, cli_extra_dirs, find_in_dirs, is_app_alias_dir, register_args, run_captured, server_argv, OLD_LAUNCHER, OLD_SERVER_NAME,
    RUN_TIMEOUT, SERVER_NAME,
};
use crate::collab::{display_path, install_info, McpInstallInfo};
use crate::mcp_json_entry::{find_entry, rename_entry, set_entry};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AiApp {
    ClaudeCode,
    ClaudeDesktop,
    Copilot,
    Vscode,
    Cursor,
}

const APPS: [AiApp; 5] = [AiApp::ClaudeCode, AiApp::ClaudeDesktop, AiApp::Copilot, AiApp::Vscode, AiApp::Cursor];

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Registered {
    No,
    /// Our entry points at this install.
    Same,
    /// There is an `alledito` entry, but it starts something else (e.g. an older install).
    Different,
}

/// What a click would do.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Action {
    /// Run `program` once per step (a stale entry is removed first).
    Command { program: String, steps: Vec<Vec<String>>, writes: String },
    /// Set `mcpServers.alledito` in `path`.
    File { path: String, entry: Value },
    /// Nothing we may do: the app is not here, or its config cannot be read → the copy way.
    Manual { reason: ManualReason, path: String, detail: String },
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ManualReason {
    NotFound,
    Unreadable,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct AppPlan {
    pub app: AiApp,
    pub found: bool,
    pub registered: Registered,
    pub action: Action,
    /// The app reads its MCP config only at launch.
    pub restart: bool,
    /// Claude Code only: there is no `claude` command, just the one inside Claude Desktop.
    pub bundled: bool,
    /// The entry found is the `slidecraft` one an earlier version wrote. It counts as registered while it still starts this
    /// install; otherwise a click replaces it.
    pub legacy: bool,
}

/// The result — never silent.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Outcome {
    Ran { program: String, args: Vec<String>, exit_code: Option<i32>, stdout: String, stderr: String, timed_out: bool },
    SpawnFailed { program: String, args: Vec<String>, error: String },
    Written { path: String, backup: Option<String> },
    WriteFailed { path: String, error: String },
    Manual { reason: ManualReason, path: String, detail: String },
}

/// Where things are on this PC (a plain value, so tests can point it at a temp dir).
#[derive(Clone, Debug, Default)]
struct Env {
    windows: bool,
    macos: bool,
    home: PathBuf,
    appdata: Option<PathBuf>,
    localappdata: Option<PathBuf>,
    copilot_home: Option<PathBuf>,
    claude_config_dir: Option<PathBuf>,
    path: Vec<PathBuf>,
}

impl Env {
    fn current() -> Result<Self, String> {
        let var = |k: &str| std::env::var_os(k).filter(|v| !v.is_empty()).map(PathBuf::from);
        let windows = cfg!(windows);
        Ok(Env {
            windows,
            macos: cfg!(target_os = "macos"),
            home: var(if windows { "USERPROFILE" } else { "HOME" }).ok_or("ホームフォルダを特定できません")?,
            appdata: var("APPDATA"),
            localappdata: var("LOCALAPPDATA"),
            copilot_home: var("COPILOT_HOME"),
            claude_config_dir: var("CLAUDE_CONFIG_DIR"),
            path: std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default(),
        })
    }

    fn extra_dirs(&self) -> Vec<PathBuf> {
        cli_extra_dirs(self.windows, Some(&self.home), self.appdata.as_deref(), self.localappdata.as_deref())
    }

    fn cli(&self, names: &[&str]) -> Option<PathBuf> {
        let dirs: Vec<PathBuf> = self.path.iter().cloned().chain(self.extra_dirs()).collect();
        find_in_dirs(&dirs, names, |p| p.is_file())
    }

    /// The `claude` command, or else the one inside Claude Desktop (`true`).
    fn claude_code(&self) -> Option<(PathBuf, bool)> {
        let dirs: Vec<PathBuf> = self.path.iter().cloned().chain(self.extra_dirs()).filter(|d| !(self.windows && is_app_alias_dir(d))).collect();
        find_in_dirs(&dirs, claude_candidates(self.windows), |p| p.is_file())
            .map(|p| (p, false))
            .or_else(|| Some((bundled_claude(&self.claude_desktop_dir()?, self.windows, self.macos)?, true)))
    }

    fn claude_desktop_dir(&self) -> Option<PathBuf> {
        if self.windows {
            return self.msix_claude_dir().or_else(|| self.appdata.as_ref().map(|a| a.join("Claude")));
        }
        Some(if self.macos { self.home.join("Library/Application Support/Claude") } else { self.home.join(".config/Claude") })
    }

    /// The redirected Roaming\Claude of an MSIX (Store-style) Claude Desktop, once the app has created it.
    fn msix_claude_dir(&self) -> Option<PathBuf> {
        let packages = self.localappdata.as_ref()?.join("Packages");
        let mut dirs: Vec<PathBuf> = fs::read_dir(packages)
            .ok()?
            .flatten()
            .filter(|e| e.file_name().to_string_lossy().starts_with("Claude_"))
            .map(|e| e.path().join("LocalCache").join("Roaming").join("Claude"))
            .filter(|p| p.is_dir())
            .collect();
        dirs.sort();
        dirs.into_iter().next()
    }

    /// The config file each app reads its user-wide MCP servers from.
    fn config(&self, app: AiApp) -> Option<PathBuf> {
        Some(match app {
            AiApp::ClaudeCode => self.claude_config_dir.as_ref().unwrap_or(&self.home).join(".claude.json"),
            AiApp::ClaudeDesktop => self.claude_desktop_dir()?.join("claude_desktop_config.json"),
            AiApp::Copilot | AiApp::Vscode => {
                self.copilot_home.clone().unwrap_or_else(|| self.home.join(".copilot")).join("mcp-config.json")
            }
            AiApp::Cursor => self.home.join(".cursor").join("mcp.json"),
        })
    }

    /// The app itself: its command on PATH, or the folder it creates on first launch.
    fn found(&self, app: AiApp) -> bool {
        match app {
            AiApp::ClaudeCode => self.claude_code().is_some(),
            AiApp::ClaudeDesktop => self.claude_desktop_dir().is_some_and(|d| d.is_dir()),
            AiApp::Copilot => self.cli(copilot_candidates(self.windows)).is_some(),
            AiApp::Vscode => self.home.join(".vscode").is_dir() || self.cli(if self.windows { &["code.cmd"] } else { &["code"] }).is_some(),
            AiApp::Cursor => self.home.join(".cursor").is_dir(),
        }
    }
}

fn copilot_candidates(windows: bool) -> &'static [&'static str] {
    if windows {
        &["copilot.exe", "copilot.cmd"]
    } else {
        &["copilot"]
    }
}

/// The `mcpServers.alledito` entry per app. Same content as the copy text (connect-targets.ts) — locked by
/// tests/fixtures/mcp-app-entries.json.
fn entry_for(app: AiApp, server: &[String]) -> Value {
    let (command, args) = server.split_first().map(|(c, a)| (c.clone(), a.to_vec())).unwrap_or_default();
    let mut e = json!({ "command": command });
    if !args.is_empty() {
        e["args"] = json!(args);
    }
    if app != AiApp::ClaudeDesktop {
        e["type"] = json!("stdio");
    }
    if matches!(app, AiApp::Copilot | AiApp::Vscode) {
        e["tools"] = json!(["*"]);
    }
    e
}

/// Does an existing entry start this install's server?
fn starts(entry: &Value, server: &[String]) -> bool {
    let args = entry.get("args").and_then(Value::as_array).cloned().unwrap_or_default();
    let argv: Vec<Value> = entry.get("command").cloned().into_iter().chain(args).collect();
    argv == server.iter().map(|s| json!(s)).collect::<Vec<_>>()
}

/// Did an earlier version of this app write this `slidecraft` entry? Another product may use the same name (the reason
/// for the new one), so only our launcher or our cli.cjs run by a node counts; any other entry is left alone.
fn is_ours(entry: &Value) -> bool {
    let name = |v: &Value| v.as_str().map(|s| s.rsplit(['/', '\\']).next().unwrap_or_default().to_lowercase()).unwrap_or_default();
    let command = entry.get("command").map(name).unwrap_or_default();
    let first = entry.get("args").and_then(|a| a.get(0)).map(name).unwrap_or_default();
    let command = command.trim_end_matches(".cmd").trim_end_matches(".exe");
    command == OLD_LAUNCHER || (matches!(command, "node" | "slidecraft-node") && first == "cli.cjs")
}

/// Does the entry an earlier version wrote still start this install? The old launcher ships next to the new one.
fn old_starts(entry: &Value, server: &[String]) -> bool {
    starts(entry, server) || (server.len() == 1 && starts(entry, &[OLD_LAUNCHER.to_string()]))
}

/// The entry of ours in `text`: ours by name, or else the one an earlier version wrote (`true`).
fn our_entry(text: &str) -> Result<Option<(Value, bool)>, String> {
    if let Some(e) = find_entry(text, SERVER_NAME)? {
        return Ok(Some((e, false)));
    }
    Ok(find_entry(text, OLD_SERVER_NAME)?.filter(is_ours).map(|e| (e, true)))
}

/// A missing file reads as empty; anything else unreadable (permissions, not UTF-8) is an error.
fn read_config(path: &Path) -> Result<String, String> {
    match fs::read_to_string(path) {
        Ok(t) => Ok(t),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(e.to_string()),
    }
}

fn plan(app: AiApp, env: &Env, server: &[String]) -> AppPlan {
    let config = env.config(app);
    let shown = config.as_deref().map(display_path).unwrap_or_default();
    let current = config.as_deref().map_or(Ok(None), |p| read_config(p).and_then(|t| our_entry(&t)));
    let registered = match &current {
        Ok(Some((e, old))) if if *old { old_starts(e, server) } else { starts(e, server) } => Registered::Same,
        Ok(Some(_)) => Registered::Different,
        _ => Registered::No,
    };
    let legacy = matches!(&current, Ok(Some((_, true))));
    let found = env.found(app);
    let file = || Action::File { path: shown.clone(), entry: entry_for(app, server) };
    let action = if !found || config.is_none() {
        Action::Manual { reason: ManualReason::NotFound, path: shown.clone(), detail: String::new() }
    } else if let Err(detail) = current {
        Action::Manual { reason: ManualReason::Unreadable, path: shown.clone(), detail }
    } else {
        match app {
            AiApp::ClaudeCode => match env.claude_code() {
                Some((p, _)) => {
                    let mut steps = vec![register_args(server)];
                    let remove = |name: &str| ["mcp", "remove", "--scope", "user", name].map(String::from).to_vec();
                    if legacy {
                        steps.push(remove(OLD_SERVER_NAME)); // after the add: a failed add leaves the old entry
                    } else if registered == Registered::Different {
                        steps.insert(0, remove(SERVER_NAME));
                    }
                    Action::Command { program: display_path(&p), steps, writes: shown.clone() }
                }
                None => file(), // unreachable: found == the command exists
            },
            // A stale entry is replaced in the file (the CLI's behaviour for an existing name is undocumented).
            AiApp::Copilot if registered == Registered::No && !legacy => match env.cli(copilot_candidates(env.windows)) {
                Some(p) => {
                    let mut args: Vec<String> = ["mcp", "add", SERVER_NAME, "--"].map(String::from).to_vec();
                    args.extend(server.iter().cloned());
                    Action::Command { program: display_path(&p), steps: vec![args], writes: shown.clone() }
                }
                None => file(),
            },
            _ => file(),
        }
    };
    let bundled = app == AiApp::ClaudeCode && env.claude_code().is_some_and(|(_, b)| b);
    AppPlan { app, found, registered, action, restart: app == AiApp::ClaudeDesktop, bundled, legacy }
}

/// Write `text` over `path` through a temp file in the same folder. An existing file is copied aside first and keeps
/// its permissions; a symlinked config (dotfiles) is edited at its target.
fn write_config(path: &Path, text: &str) -> Result<Option<PathBuf>, String> {
    let err = |e: std::io::Error| e.to_string();
    let real = if path.exists() { fs::canonicalize(path).map_err(err)? } else { path.to_path_buf() };
    let dir = real.parent().ok_or("設定ファイルのフォルダを特定できません")?;
    fs::create_dir_all(dir).map_err(err)?;
    let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or_default();
    let beside = |suffix: String| {
        let mut n: OsString = real.file_name().unwrap_or_default().to_os_string();
        n.push(suffix);
        dir.join(n)
    };
    let backup = if real.exists() {
        let b = beside(format!(".alledito-backup-{stamp}"));
        fs::copy(&real, &b).map_err(err)?;
        Some(b)
    } else {
        None
    };
    let tmp = beside(format!(".alledito-tmp-{stamp}"));
    let write = || -> std::io::Result<()> {
        if let Some(b) = &backup {
            fs::copy(b, &tmp)?; // carries the permissions over before any new content is written
        }
        fs::write(&tmp, text)?;
        fs::rename(&tmp, &real)
    };
    write().map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })?;
    Ok(backup)
}

fn apply(app: AiApp, env: &Env, server: &[String]) -> Outcome {
    match plan(app, env, server).action {
        Action::Manual { reason, path, detail } => Outcome::Manual { reason, path, detail },
        Action::File { path: shown, entry } => {
            let run = || {
                let path = env.config(app).ok_or("設定ファイルの場所を特定できません")?;
                let text = read_config(&path)?;
                let next = match our_entry(&text)? {
                    Some((_, true)) => rename_entry(&text, OLD_SERVER_NAME, SERVER_NAME, &entry)?,
                    _ => set_entry(&text, SERVER_NAME, &entry)?,
                };
                write_config(&path, &next)
            };
            match run() {
                Ok(backup) => Outcome::Written { path: shown, backup: backup.map(|b| display_path(&b)) },
                Err(error) => Outcome::WriteFailed { path: shown, error },
            }
        }
        Action::Command { program, steps, .. } => run_steps(&program, steps, child_path(&env.path, Path::new(&program).parent(), &env.extra_dirs())),
    }
}

/// Run the steps in order, stopping at the first that does not exit 0; the last one run is reported.
fn run_steps(program: &str, steps: Vec<Vec<String>>, path: Option<OsString>) -> Outcome {
    let mut last = Outcome::SpawnFailed { program: program.into(), args: vec![], error: String::new() };
    for args in steps {
        let mut cmd = Command::new(program);
        cmd.args(&args);
        if let Some(p) = &path {
            cmd.env("PATH", p);
        }
        let program = program.to_string();
        match run_captured(cmd, RUN_TIMEOUT) {
            Err(error) => return Outcome::SpawnFailed { program, args, error },
            Ok(c) => {
                let ok = c.exit_code == Some(0);
                last = Outcome::Ran { program, args, exit_code: c.exit_code, stdout: c.stdout, stderr: c.stderr, timed_out: c.timed_out };
                if !ok {
                    break;
                }
            }
        }
    }
    last
}

/// Claude Desktop starts servers without the user's shell PATH, so it always gets the real paths; the other apps get
/// what the copy text says.
fn server_for(app: AiApp, info: &McpInstallInfo) -> Vec<String> {
    server_argv(info.launcher_on_path && app != AiApp::ClaudeDesktop, &info.node_path, &info.cli_path)
}

/// Read-only: what is on this PC and what a click would do, for all apps.
#[tauri::command]
pub fn ai_app_plans(app: tauri::AppHandle) -> Result<Vec<AppPlan>, String> {
    let (env, info) = (Env::current()?, install_info(&app)?);
    Ok(APPS.iter().map(|a| plan(*a, &env, &server_for(*a, &info))).collect())
}

/// Do it — called only after the user saw the plan and pressed つなぐ. Off the core thread (waits on a child process).
#[tauri::command]
pub async fn register_ai_app(app: tauri::AppHandle, target: AiApp) -> Result<Outcome, String> {
    tauri::async_runtime::spawn_blocking(move || Ok(apply(target, &Env::current()?, &server_for(target, &install_info(&app)?)))).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
#[path = "ai_app_register_tests.rs"]
mod tests;
