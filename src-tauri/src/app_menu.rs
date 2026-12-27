//! macOS app menu (#1033): Tauri's default menu with its Quit item replaced by our own.
//!
//! The predefined Quit sends `terminate:` straight to NSApp, which ends the app without a CloseRequested event, so
//! the webview never gets to ask about unsaved work. Ours closes the main window instead: that emits CloseRequested,
//! and once the window is really gone the app exits as usual. Quit from the Dock icon and logging out still use
//! `terminate:` and are NOT covered (tao offers no hook for them).

use tauri::menu::{Menu, MenuEvent, MenuItem};
use tauri::{AppHandle, Manager, Runtime};

const QUIT_ID: &str = "slidecraft-quit";

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let menu = Menu::default(app)?;
    let items = menu.items()?;
    // The app submenu comes first and ends with Quit (tauri `Menu::default`).
    if let Some(app_menu) = items.first().and_then(|item| item.as_submenu()) {
        let count = app_menu.items()?.len();
        if count > 0 {
            app_menu.remove_at(count - 1)?;
        }
        let label = format!("Quit {}", app.package_info().name);
        app_menu.append(&MenuItem::with_id(
            app,
            QUIT_ID,
            label,
            true,
            Some("CmdOrCtrl+Q"),
        )?)?;
    }
    Ok(menu)
}

pub fn on_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    if event.id().as_ref() != QUIT_ID {
        return;
    }
    let closing = app.get_webview_window("main").map(|w| w.close());
    if !matches!(closing, Some(Ok(()))) {
        app.exit(0); // no window left to ask
    }
}
