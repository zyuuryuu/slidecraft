//! Quitting asks about unsaved work first (#1033).
//!
//! The question itself lives in the webview (src/components/useCloseGuard.ts) and is triggered by the window's
//! CloseRequested event. On macOS a quit (⌘Q, the Dock's Quit, logging out, shutting down) sends `terminate:` to
//! NSApplication instead, which ends the app without that event. See `macos` below for how it is routed there.

use tauri::{AppHandle, Manager};

/// The close question is about to be asked: show the window even if it is minimized, hidden or behind others.
#[tauri::command]
pub fn bring_to_front(app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    app.show().map_err(|e| e.to_string())?; // un-hide (⌘H)
    if let Some(window) = app.get_webview_window("main") {
        window.unminimize().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
    }
    // `set_focus` does nothing while the window is still coming back from the Dock or from hiding.
    #[cfg(target_os = "macos")]
    macos::activate();
    Ok(())
}

/// The window stays open (cancelled, or saving failed). Only macOS waits for this answer.
#[tauri::command]
pub fn quit_cancelled() {
    #[cfg(target_os = "macos")]
    macos::answer(false);
}

/// AppKit asks the application delegate `applicationShouldTerminate:` before every quit. tao owns that delegate and
/// does not implement the method, so we add it to tao's class. It answers "later", closes the main window (which asks
/// about unsaved work), and `answer` passes on the outcome. A log out waits meanwhile, and goes on or is called off.
///
/// Uses the Objective-C runtime directly: a few C functions of the system, no extra crate.
#[cfg(target_os = "macos")]
pub mod macos {
    use std::ffi::{c_char, c_void, CStr};
    use std::ptr::null_mut;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::OnceLock;
    use tauri::{AppHandle, Manager};

    type Id = *mut c_void;
    type Sel = *const c_void;

    // NSApplicationTerminateReply
    const TERMINATE_NOW: usize = 1;
    const TERMINATE_LATER: usize = 2;

    #[link(name = "objc")]
    extern "C" {
        fn objc_getClass(name: *const c_char) -> Id;
        fn object_getClass(obj: Id) -> Id;
        fn sel_registerName(name: *const c_char) -> Sel;
        fn class_addMethod(class: Id, name: Sel, imp: *const c_void, types: *const c_char) -> bool;
        fn objc_msgSend(); // cast to the real signature at each call
    }

    extern "C" {
        static _dispatch_main_q: c_void;
        fn dispatch_async_f(queue: *const c_void, context: *mut c_void, work: extern "C" fn(*mut c_void));
    }

    static APP: OnceLock<AppHandle> = OnceLock::new();
    /// AppKit got "later" and is waiting for the answer.
    static WAITING: AtomicBool = AtomicBool::new(false);

    /// Call on the main thread, once the event loop (and so tao's delegate) exists.
    pub fn install(app: &AppHandle) {
        let _ = APP.set(app.clone());
        // SAFETY: main thread; `should_terminate` has the C signature the type string describes
        // (returns NSUInteger; self, _cmd, sender).
        let added = unsafe {
            let delegate = send(shared_application(), c"delegate");
            !delegate.is_null()
                && class_addMethod(
                    object_getClass(delegate),
                    sel_registerName(c"applicationShouldTerminate:".as_ptr()),
                    should_terminate as *const c_void,
                    c"Q@:@".as_ptr(),
                )
        };
        if !added {
            eprintln!("[slidecraft] could not hook applicationShouldTerminate: quitting will not ask about unsaved work");
        }
    }

    extern "C" fn should_terminate(_this: Id, _cmd: Sel, _sender: Id) -> usize {
        if WAITING.swap(true, Ordering::SeqCst) {
            return TERMINATE_LATER; // already asking
        }
        // `close` only queues the request; the event loop keeps running while AppKit waits.
        let closing = APP.get().and_then(|app| app.get_webview_window("main")).map(|w| w.close());
        if matches!(closing, Some(Ok(()))) {
            return TERMINATE_LATER;
        }
        WAITING.store(false, Ordering::SeqCst);
        TERMINATE_NOW // no window left to ask
    }

    /// Pass the outcome on to AppKit. False when it was not waiting (the window was closed by its own button).
    pub fn answer(quit: bool) -> bool {
        if !WAITING.swap(false, Ordering::SeqCst) {
            return false;
        }
        // Queued, because a "yes" runs tao's exit handler, which must not start inside another tao event.
        // SAFETY: the main queue is a system global; `reply` matches dispatch_function_t and reads `context` as a flag.
        unsafe { dispatch_async_f(&raw const _dispatch_main_q, quit as usize as *mut c_void, reply) };
        true
    }

    /// Make this the frontmost app. Main thread only (where Tauri runs non-async commands).
    pub fn activate() {
        // SAFETY: the signature is -[NSApplication activateIgnoringOtherApps:(BOOL)].
        unsafe {
            let msg: extern "C" fn(Id, Sel, bool) = std::mem::transmute(objc_msgSend as *const c_void);
            msg(shared_application(), sel_registerName(c"activateIgnoringOtherApps:".as_ptr()), true);
        }
    }

    extern "C" fn reply(context: *mut c_void) {
        // SAFETY: on the main thread; the signature is -[NSApplication replyToApplicationShouldTerminate:(BOOL)].
        unsafe {
            let msg: extern "C" fn(Id, Sel, bool) = std::mem::transmute(objc_msgSend as *const c_void);
            msg(shared_application(), sel_registerName(c"replyToApplicationShouldTerminate:".as_ptr()), !context.is_null());
        }
    }

    unsafe fn shared_application() -> Id {
        send(objc_getClass(c"NSApplication".as_ptr()), c"sharedApplication")
    }

    /// Send a message without arguments that returns an object.
    unsafe fn send(target: Id, selector: &CStr) -> Id {
        if target.is_null() {
            return null_mut();
        }
        let msg: extern "C" fn(Id, Sel) -> Id = std::mem::transmute(objc_msgSend as *const c_void);
        msg(target, sel_registerName(selector.as_ptr()))
    }
}
