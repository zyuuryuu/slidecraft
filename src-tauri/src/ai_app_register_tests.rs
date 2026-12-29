//! #979: detection, the plan per app, and the write — against a temp home, so every OS layout runs on any host.

use super::*;
use std::sync::atomic::{AtomicU32, Ordering};

static N: AtomicU32 = AtomicU32::new(0);

struct Home(PathBuf);
impl Home {
    fn new() -> Self {
        let d = std::env::temp_dir().join(format!("alledito-979-{}-{}", std::process::id(), N.fetch_add(1, Ordering::Relaxed)));
        fs::create_dir_all(&d).unwrap();
        Home(fs::canonicalize(d).unwrap())
    }
    fn put(&self, rel: &str, text: &str) -> PathBuf {
        let p = self.0.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(&p, text).unwrap();
        p
    }
    fn env(&self) -> Env {
        Env { home: self.0.clone(), path: vec![self.0.join("bin")], ..Env::default() }
    }
}
impl Drop for Home {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn argv() -> Vec<String> {
    vec!["alledito-mcp".into()]
}

#[derive(Deserialize)]
struct EntryCase {
    app: AiApp,
    server: Vec<String>,
    entry: Value,
}

// R8: tests/connect-targets-823.test.ts asserts the same fixture against the copy text.
#[test]
fn entries_match_the_shared_fixture() {
    let cases: Vec<EntryCase> = serde_json::from_str(include_str!("../../tests/fixtures/mcp-app-entries.json")).unwrap();
    assert!(cases.len() >= 6);
    for c in cases {
        assert_eq!(entry_for(c.app, &c.server), c.entry, "{:?}", c.app);
    }
}

#[test]
fn an_empty_pc_has_no_app_and_nothing_is_written() {
    let h = Home::new();
    // The extra dirs also hold system folders (/usr/local/bin …), so only the folder-detected apps are asserted.
    for app in [AiApp::ClaudeDesktop, AiApp::Cursor] {
        let p = plan(app, &h.env(), &argv());
        assert!(!p.found);
        assert!(matches!(p.action, Action::Manual { reason: ManualReason::NotFound, .. }), "{p:?}");
        assert!(matches!(apply(app, &h.env(), &argv()), Outcome::Manual { .. }));
    }
    assert_eq!(fs::read_dir(&h.0).unwrap().count(), 0);
}

#[test]
fn existing_items_survive_and_a_backup_is_kept() {
    let h = Home::new();
    let src = "{\n  \"mcpServers\": {\n    \"other\": { \"url\": \"https://example.com\" }\n  },\n  \"keep\": [1, 2]\n}\n";
    let path = h.put(".cursor/mcp.json", src);
    assert_eq!(plan(AiApp::Cursor, &h.env(), &argv()).registered, Registered::No);
    let Outcome::Written { backup: Some(backup), .. } = apply(AiApp::Cursor, &h.env(), &argv()) else { panic!() };
    assert_eq!(fs::read_to_string(backup).unwrap(), src);
    let mut after: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
    assert_eq!(after["mcpServers"].as_object_mut().unwrap().remove("alledito"), Some(entry_for(AiApp::Cursor, &argv())));
    assert_eq!(after, serde_json::from_str::<Value>(src).unwrap());
    assert_eq!(plan(AiApp::Cursor, &h.env(), &argv()).registered, Registered::Same);
    assert_eq!(fs::read_dir(h.0.join(".cursor")).unwrap().count(), 2); // the config and its backup, no temp file
}

#[test]
fn a_broken_config_is_not_touched() {
    let h = Home::new();
    let path = h.put(".cursor/mcp.json", "{ \"mcpServers\": { // mine\n");
    let p = plan(AiApp::Cursor, &h.env(), &argv());
    assert!(matches!(&p.action, Action::Manual { reason: ManualReason::Unreadable, detail, .. } if !detail.is_empty()), "{p:?}");
    assert!(matches!(apply(AiApp::Cursor, &h.env(), &argv()), Outcome::Manual { reason: ManualReason::Unreadable, .. }));
    assert_eq!(fs::read_to_string(path).unwrap(), "{ \"mcpServers\": { // mine\n");
    assert_eq!(fs::read_dir(h.0.join(".cursor")).unwrap().count(), 1);
}

#[test]
fn vscode_writes_the_copilot_file_new_when_missing() {
    let h = Home::new();
    fs::create_dir_all(h.0.join(".vscode")).unwrap();
    let Outcome::Written { path, backup: None } = apply(AiApp::Vscode, &h.env(), &argv()) else { panic!() };
    assert_eq!(PathBuf::from(&path), h.0.join(".copilot").join("mcp-config.json"));
    assert_eq!(find_entry(&fs::read_to_string(path).unwrap(), "alledito").unwrap(), Some(entry_for(AiApp::Vscode, &argv())));
    // $COPILOT_HOME replaces ~/.copilot.
    let env = Env { copilot_home: Some(h.0.join("ch")), ..h.env() };
    assert_eq!(env.config(AiApp::Vscode), Some(h.0.join("ch").join("mcp-config.json")));
}

#[test]
fn the_clis_own_their_registration() {
    let h = Home::new();
    h.put("bin/claude", "");
    h.put("bin/copilot", "");
    let steps = |app| match plan(app, &h.env(), &argv()).action {
        Action::Command { steps, .. } => steps.iter().map(|s| s.join(" ")).collect::<Vec<_>>(),
        a => panic!("{a:?}"),
    };
    assert_eq!(steps(AiApp::ClaudeCode), ["mcp add --scope user alledito -- alledito-mcp"]);
    assert_eq!(steps(AiApp::Copilot), ["mcp add alledito -- alledito-mcp"]);

    let stale = r#"{"mcpServers":{"alledito":{"command":"/old/node","args":["/old/cli.cjs"]}}}"#;
    h.put(".claude.json", stale);
    h.put(".copilot/mcp-config.json", stale);
    assert_eq!(plan(AiApp::ClaudeCode, &h.env(), &argv()).registered, Registered::Different);
    assert_eq!(steps(AiApp::ClaudeCode), ["mcp remove --scope user alledito", "mcp add --scope user alledito -- alledito-mcp"]);
    assert!(matches!(plan(AiApp::Copilot, &h.env(), &argv()).action, Action::File { .. }));

    // What Claude Code itself writes counts as registered.
    h.put(".claude.json", r#"{"mcpServers":{"alledito":{"type":"stdio","command":"alledito-mcp","args":[],"env":{}}}}"#);
    assert_eq!(plan(AiApp::ClaudeCode, &h.env(), &argv()).registered, Registered::Same);
}

#[test]
fn claude_desktop_config_per_os() {
    let h = Home::new();
    let cfg = |e: &Env| e.config(AiApp::ClaudeDesktop).unwrap();
    assert_eq!(cfg(&Env { macos: true, ..h.env() }), h.0.join("Library/Application Support/Claude/claude_desktop_config.json"));
    assert_eq!(cfg(&h.env()), h.0.join(".config/Claude/claude_desktop_config.json"));
    let win = Env { windows: true, appdata: Some(h.0.join("Roaming")), localappdata: Some(h.0.join("Local")), ..h.env() };
    assert_eq!(cfg(&win), h.0.join("Roaming").join("Claude").join("claude_desktop_config.json"));
    let msix = h.0.join("Local/Packages/Claude_pzs8sxrjxfjjc/LocalCache/Roaming/Claude");
    fs::create_dir_all(&msix).unwrap();
    assert_eq!(cfg(&win), msix.join("claude_desktop_config.json"));
    let p = plan(AiApp::ClaudeDesktop, &win, &argv());
    assert!(p.found && p.restart);
}

// #1005: a PC with only Claude Desktop — no `claude` command, but the Code tab's own copy.
#[test]
fn claude_code_inside_claude_desktop_is_found_and_used() {
    let h = Home::new();
    let win = Env { windows: true, appdata: Some(h.0.join("Roaming")), localappdata: Some(h.0.join("Local")), ..h.env() };
    let msix = "Local/Packages/Claude_pzs8sxrjxfjjc/LocalCache/Roaming/Claude";
    fs::create_dir_all(h.0.join(msix)).unwrap();
    let none = plan(AiApp::ClaudeCode, &win, &argv());
    assert!(!none.found && !none.bundled);

    // Newest by number, not by text; a version folder still without its program is passed over.
    h.put(&format!("{msix}/claude-code/2.1.9/claude.exe"), "");
    let newest = h.put(&format!("{msix}/claude-code/2.1.74/claude.exe"), "");
    fs::create_dir_all(h.0.join(msix).join("claude-code/2.1.80")).unwrap();
    fs::create_dir_all(h.0.join(msix).join("claude-code/tmp")).unwrap();
    let p = plan(AiApp::ClaudeCode, &win, &argv());
    assert!(p.found && p.bundled && !p.restart);
    let Action::Command { program, steps, writes } = p.action else { panic!() };
    assert_eq!(PathBuf::from(program), newest);
    assert_eq!(steps, [["mcp", "add", "--scope", "user", "alledito", "--", "alledito-mcp"]]);
    assert_eq!(PathBuf::from(writes), h.0.join(".claude.json"));

    // The Store alias of Claude Desktop is not the CLI; a real `claude` command wins over the copy inside the app.
    let alias = h.put("Local/Microsoft/WindowsApps/claude.exe", "");
    let aliased = Env { path: vec![alias.parent().unwrap().to_path_buf()], ..win.clone() };
    assert!(plan(AiApp::ClaudeCode, &aliased, &argv()).bundled);
    let cli = h.put("bin/claude.exe", "");
    let p = plan(AiApp::ClaudeCode, &win, &argv());
    assert!(!p.bundled && matches!(&p.action, Action::Command { program, .. } if *program == display_path(&cli)), "{p:?}");
}

#[test]
fn claude_code_inside_claude_desktop_per_os() {
    let h = Home::new();
    let mac = h.0.join("Library/Application Support/Claude");
    assert_eq!(crate::claude_register::bundled_claude(&mac, false, true), None);
    let old = h.put("Library/Application Support/Claude/claude-code/2.1.266/claude.app/Contents/MacOS/claude", "");
    assert_eq!(crate::claude_register::bundled_claude(&mac, false, true), Some(old));
    let build = h.put("Library/Application Support/Claude/claude-code/2.1.309/b1/claude.app/Contents/MacOS/claude", "");
    assert_eq!(crate::claude_register::bundled_claude(&mac, false, true), Some(build));
    let linux = h.put(".config/Claude/claude-code/2.1.351/claude", "");
    assert_eq!(crate::claude_register::bundled_claude(&h.0.join(".config/Claude"), false, false), Some(linux));
}

#[cfg(unix)]
#[test]
fn permissions_and_symlinks_are_kept() {
    use std::os::unix::fs::PermissionsExt;
    let h = Home::new();
    let real = h.put("dotfiles/mcp.json", "{}");
    fs::set_permissions(&real, fs::Permissions::from_mode(0o600)).unwrap();
    fs::create_dir_all(h.0.join(".cursor")).unwrap();
    std::os::unix::fs::symlink(&real, h.0.join(".cursor/mcp.json")).unwrap();
    assert!(matches!(apply(AiApp::Cursor, &h.env(), &argv()), Outcome::Written { .. }));
    assert!(fs::symlink_metadata(h.0.join(".cursor/mcp.json")).unwrap().is_symlink());
    assert_eq!(fs::metadata(&real).unwrap().permissions().mode() & 0o777, 0o600);
    assert!(fs::read_to_string(&real).unwrap().contains("alledito-mcp"));
}

#[cfg(unix)]
#[test]
fn steps_stop_at_the_first_failure_and_report_it() {
    let sh = |s: &str| vec!["-c".to_string(), s.to_string()];
    let o = run_steps("/bin/sh", vec![sh("echo no >&2; exit 3"), sh("echo never")], None);
    assert!(matches!(&o, Outcome::Ran { exit_code: Some(3), stderr, stdout, .. } if stderr == "no\n" && stdout.is_empty()), "{o:?}");
    assert!(matches!(run_steps("/bin/sh", vec![sh("exit 0"), sh("echo ok")], None), Outcome::Ran { exit_code: Some(0), stdout, .. } if stdout == "ok\n"));
    assert!(matches!(run_steps("/no/such/program", vec![vec![]], None), Outcome::SpawnFailed { .. }));
}

#[test]
fn plan_and_outcome_have_the_shape_the_webview_reads() {
    let h = Home::new();
    fs::create_dir_all(h.0.join(".cursor")).unwrap();
    let v = serde_json::to_value(plan(AiApp::Cursor, &h.env(), &argv())).unwrap();
    assert_eq!(
        v,
        json!({"app": "cursor", "found": true, "registered": "no", "restart": false, "bundled": false, "legacy": false,
               "action": {"kind": "file", "path": display_path(&h.0.join(".cursor").join("mcp.json")), "entry": {"command": "alledito-mcp", "type": "stdio"}}})
    );
    let ran = Outcome::Ran { program: "p".into(), args: vec![], exit_code: Some(1), stdout: "o".into(), stderr: "e".into(), timed_out: false };
    assert_eq!(serde_json::to_value(ran).unwrap(), json!({"kind": "ran", "program": "p", "args": [], "exitCode": 1, "stdout": "o", "stderr": "e", "timedOut": false}));
    let m = Outcome::Manual { reason: ManualReason::NotFound, path: "x".into(), detail: "".into() };
    assert_eq!(serde_json::to_value(m).unwrap(), json!({"kind": "manual", "reason": "notFound", "path": "x", "detail": ""}));
    assert_eq!(serde_json::to_value(Outcome::WriteFailed { path: "x".into(), error: "e".into() }).unwrap()["kind"], "writeFailed");
}

#[test]
fn claude_desktop_gets_real_paths_even_with_the_launcher() {
    let info = McpInstallInfo { os: "macos", launcher_on_path: true, node_path: "/n".into(), cli_path: "/c".into() };
    assert_eq!(server_for(AiApp::ClaudeDesktop, &info), ["/n", "/c"]);
    assert_eq!(server_for(AiApp::Cursor, &info), ["alledito-mcp"]);
}

// ── The rename from SlideCraft (ADR-0055): what 0.6.0 wrote keeps working, and a click moves it to the new name. ──

fn paths(dir: &str) -> Vec<String> {
    vec![format!("{dir}/node"), format!("{dir}/cli.cjs")]
}

#[test]
fn an_entry_written_as_slidecraft_counts_while_it_starts_this_install() {
    let h = Home::new();
    h.put("bin/claude", "");
    for entry in [r#"{"type":"stdio","command":"slidecraft-mcp","args":[],"env":{}}"#, r#"{"command":"slidecraft-mcp"}"#] {
        h.put(".claude.json", &format!(r#"{{"mcpServers":{{"slidecraft":{entry}}}}}"#));
        let p = plan(AiApp::ClaudeCode, &h.env(), &argv());
        assert!(p.registered == Registered::Same && p.legacy, "{p:?}");
    }
    // Real paths: the Windows installers keep the folder, so the paths stay the same.
    h.put(".cursor/mcp.json", r#"{"mcpServers":{"slidecraft":{"command":"/L/SlideCraft/node","args":["/L/SlideCraft/cli.cjs"]}}}"#);
    assert_eq!(plan(AiApp::Cursor, &h.env(), &paths("/L/SlideCraft")).registered, Registered::Same);
    // macOS: the .app has a new name, so the old paths start nothing.
    assert_eq!(plan(AiApp::Cursor, &h.env(), &paths("/A/Alledito.app")).registered, Registered::Different);
}

#[test]
fn a_dead_slidecraft_entry_is_replaced_in_place() {
    let h = Home::new();
    let src = r#"{"mcpServers":{"a":{"command":"a"},"slidecraft":{"command":"/old/node","args":["/old/cli.cjs"],"type":"stdio"},"b":{"command":"b"}},"x":[1,2]}"#;
    let path = h.put(".cursor/mcp.json", src);
    let p = plan(AiApp::Cursor, &h.env(), &argv());
    assert!(p.registered == Registered::Different && p.legacy && matches!(p.action, Action::File { .. }), "{p:?}");
    let Outcome::Written { backup: Some(backup), .. } = apply(AiApp::Cursor, &h.env(), &argv()) else { panic!() };
    assert_eq!(fs::read_to_string(backup).unwrap(), src);
    let out = fs::read_to_string(path).unwrap();
    assert!(out.starts_with(r#"{"mcpServers":{"a":{"command":"a"},"alledito": {"#) && out.ends_with(r#","b":{"command":"b"}},"x":[1,2]}"#), "{out}");
    let p = plan(AiApp::Cursor, &h.env(), &argv());
    assert!(p.registered == Registered::Same && !p.legacy);

    // Claude Code: the new entry first, so a failure keeps the old one. Copilot: in the file, like any stale entry.
    h.put("bin/claude", "");
    h.put("bin/copilot", "");
    h.put(".claude.json", src);
    h.put(".copilot/mcp-config.json", src);
    let Action::Command { steps, .. } = plan(AiApp::ClaudeCode, &h.env(), &argv()).action else { panic!() };
    assert_eq!(steps.iter().map(|s| s.join(" ")).collect::<Vec<_>>(), ["mcp add --scope user alledito -- alledito-mcp", "mcp remove --scope user slidecraft"]);
    assert!(matches!(plan(AiApp::Copilot, &h.env(), &argv()).action, Action::File { .. }));
}

#[test]
fn another_products_slidecraft_entry_is_left_alone() {
    let h = Home::new();
    for other in [r#"{"url":"https://example.com/mcp"}"#, r#"{"command":"npx","args":["-y","slidecraft"]}"#, r#"{"command":"node","args":["server.js"]}"#] {
        let path = h.put(".cursor/mcp.json", &format!(r#"{{"mcpServers":{{"slidecraft":{other}}}}}"#));
        let p = plan(AiApp::Cursor, &h.env(), &argv());
        assert!(p.registered == Registered::No && !p.legacy, "{p:?}");
        assert!(matches!(apply(AiApp::Cursor, &h.env(), &argv()), Outcome::Written { .. }));
        let after = fs::read_to_string(path).unwrap();
        assert_eq!(find_entry(&after, "slidecraft").unwrap(), Some(serde_json::from_str(other).unwrap()));
        assert_eq!(find_entry(&after, "alledito").unwrap(), Some(entry_for(AiApp::Cursor, &argv())));
    }
}
