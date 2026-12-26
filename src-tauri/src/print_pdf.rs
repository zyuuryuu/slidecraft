//! print_pdf.rs — the File menu's 📕 PDF and 🖼 PNG. Runs the bundled MCP server's OWN `--print-pdf` / `--print-png`
//! (src/mcp/pdf-export.ts, png-export.ts): browser discovery, confinement and drawing exist only there (R8); these
//! commands start it, feed the HTML to its stdin and hand back the one JSON line it printed.
//!
//! The webview sends only the document, never a path or an argument: the program is the bundled node + cli.cjs, the
//! printed page has no file:// origin, and the file comes back as data that the webview saves through the Save dialog.

use std::process::Command;
use std::time::Duration;

use crate::claude_register::run_piped;
use crate::collab::install_info;

/// The printing side gives up after 50 s and says why; this only guards a genuine hang.
const PRINT_TIMEOUT: Duration = Duration::from_secs(70);

fn run_print(node_path: &str, cli_path: &str, mode: &str, html: String) -> Result<String, String> {
    let mut cmd = Command::new(node_path);
    cmd.args([cli_path, mode]);
    let c = run_piped(cmd, PRINT_TIMEOUT, Some(html.into_bytes()))?;
    if c.timed_out {
        return Err(format!("timed out after {} s", PRINT_TIMEOUT.as_secs()));
    }
    if c.stdout.trim().is_empty() {
        return Err(format!("exit {:?}: {}", c.exit_code, c.stderr.trim()));
    }
    Ok(c.stdout)
}

/// HTML → the `PrintReply` JSON line. Off the core thread because it waits on a child for a few seconds.
async fn print(app: tauri::AppHandle, mode: &'static str, html: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let info = install_info(&app)?;
        run_print(&info.node_path, &info.cli_path, mode, html)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// One slide per page.
#[tauri::command]
pub async fn print_pdf(app: tauri::AppHandle, html: String) -> Result<String, String> {
    print(app, "--print-pdf", html).await
}

/// Every slide as a PNG, in one ZIP.
#[tauri::command]
pub async fn print_png(app: tauri::AppHandle, html: String) -> Result<String, String> {
    print(app, "--print-png", html).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    fn script(name: &str, body: &str) -> String {
        let p = std::env::temp_dir().join(format!(
            "slidecraft-print-pdf-{}-{name}.sh",
            std::process::id()
        ));
        std::fs::write(&p, body).unwrap();
        p.to_string_lossy().into_owned()
    }

    /// Larger than any pipe buffer and than claude_register's display cap: nothing may block or be cut.
    #[cfg(unix)]
    #[test]
    fn passes_the_whole_document_through() {
        let sh = script("echo", "[ \"$1\" = --print-png ] && cat");
        let html = "あ".repeat(1_000_000);
        assert_eq!(
            run_print("/bin/sh", &sh, "--print-png", html.clone()),
            Ok(html)
        );
        std::fs::remove_file(sh).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_silent_exit_is_an_error_with_the_stderr() {
        let sh = script("fail", "echo broken >&2; exit 3");
        let e = run_print("/bin/sh", &sh, "--print-png", "x".into()).unwrap_err();
        assert!(e.contains("3") && e.contains("broken"), "{e}");
        std::fs::remove_file(sh).unwrap();
    }

    #[test]
    fn a_missing_node_is_an_error() {
        assert!(run_print(
            "/definitely/not/here/node",
            "cli.cjs",
            "--print-pdf",
            "x".into()
        )
        .is_err());
    }
}
