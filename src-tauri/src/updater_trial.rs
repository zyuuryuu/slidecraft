//! TRIAL ONLY (#120) — not for main. With SLIDECRAFT_TRIAL_UPDATE=<manifest url> set, the app checks for an update at
//! startup and installs it without any UI, writing one line per step to SLIDECRAFT_TRIAL_LOG.

use std::io::Write;
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::UpdaterExt;

fn log(line: &str) {
    if let Ok(path) = std::env::var("SLIDECRAFT_TRIAL_LOG") {
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)
        {
            let _ = writeln!(f, "{line}");
        }
    }
}

pub fn start(app: &AppHandle) {
    let Ok(endpoint) = std::env::var("SLIDECRAFT_TRIAL_UPDATE") else {
        return;
    };
    let app = app.clone();
    log(&format!("running {}", app.package_info().version));
    tauri::async_runtime::spawn(async move {
        // Let the collab sidecar (the app's own node.exe) start first, as it would for a real user.
        tokio_sleep(12).await;
        match run(&app, &endpoint).await {
            Ok(line) => log(&line),
            Err(e) => log(&format!("error {e}")),
        }
    });
}

async fn tokio_sleep(secs: u64) {
    let _ = tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(std::time::Duration::from_secs(secs))
    })
    .await;
}

async fn run(app: &AppHandle, endpoint: &str) -> Result<String, Box<dyn std::error::Error>> {
    let handle = app.clone();
    let updater = app
        .updater_builder()
        .endpoints(vec![endpoint.parse()?])?
        .on_before_exit(move || {
            crate::collab::reap(&handle);
            crate::local_ai::reap(&handle);
            handle.cleanup_before_exit();
            log("before-exit: own sidecars reaped");
        })
        .build()?;
    let Some(update) = updater.check().await? else {
        return Ok("up-to-date".into());
    };
    log(&format!(
        "found {} target {}",
        update.version, update.download_url
    ));
    let bytes = update.download(|_, _| {}, || {}).await?;
    log(&format!("verified {} bytes", bytes.len()));
    update.install(bytes)?;
    // Windows never gets here (the plugin exits the process once the installer is running).
    log("installed");
    if app.get_webview_window("main").is_some() {
        app.restart();
    }
    Ok("no window".into())
}
