// menu.rs — the macOS app menu: Tauri's default, minus Close Window, with a Quit item the app can intercept.
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu, WINDOW_SUBMENU_ID};
use tauri::{AppHandle, Runtime};

pub const QUIT_ID: &str = "quit";
const QUIT_LABEL: &str = "Quit canopy";
const QUIT_ACCELERATOR: &str = "CmdOrCtrl+Q";

// Two departures from Menu::default, both because a native menu item owns its accelerator outright:
// the predefined Quit terminates the process with no event the app can prevent, so Quit is a plain
// item handled in lib.rs; and Close Window is gone so Cmd+W reaches the webview's own shortcut.
pub fn build<R: Runtime>(handle: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let app_name = handle.package_info().name.clone();
    Menu::with_items(
        handle,
        &[
            &Submenu::with_items(
                handle,
                app_name,
                true,
                &[
                    &PredefinedMenuItem::about(handle, None, None)?,
                    &PredefinedMenuItem::separator(handle)?,
                    &PredefinedMenuItem::services(handle, None)?,
                    &PredefinedMenuItem::separator(handle)?,
                    &PredefinedMenuItem::hide(handle, None)?,
                    &PredefinedMenuItem::hide_others(handle, None)?,
                    &PredefinedMenuItem::separator(handle)?,
                    &MenuItem::with_id(handle, QUIT_ID, QUIT_LABEL, true, Some(QUIT_ACCELERATOR))?,
                ],
            )?,
            &Submenu::with_items(
                handle,
                "Edit",
                true,
                &[
                    &PredefinedMenuItem::undo(handle, None)?,
                    &PredefinedMenuItem::redo(handle, None)?,
                    &PredefinedMenuItem::separator(handle)?,
                    &PredefinedMenuItem::cut(handle, None)?,
                    &PredefinedMenuItem::copy(handle, None)?,
                    &PredefinedMenuItem::paste(handle, None)?,
                    &PredefinedMenuItem::select_all(handle, None)?,
                ],
            )?,
            &Submenu::with_items(handle, "View", true, &[&PredefinedMenuItem::fullscreen(handle, None)?])?,
            &Submenu::with_id_and_items(
                handle,
                WINDOW_SUBMENU_ID,
                "Window",
                true,
                &[
                    &PredefinedMenuItem::minimize(handle, None)?,
                    &PredefinedMenuItem::maximize(handle, None)?,
                ],
            )?,
        ],
    )
}
