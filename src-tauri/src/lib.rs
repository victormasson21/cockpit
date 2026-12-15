mod auth;
mod claude_session;
mod commands;
mod deduce;
mod editor;
mod git;
mod github;
mod keychain;
mod menu;
mod notepad;
mod pr_reviews;
mod pty;
mod settings;
mod shell_env;
mod slack;
mod worktree;

use tauri::{AppHandle, Manager, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

const MAIN_WINDOW: &str = "main";
const EXIT_CONFIRM_MESSAGE: &str = "Running terminals will stop.";
const EXIT_CONFIRM_CANCEL: &str = "Cancel";
const CLOSE_CONFIRM_TITLE: &str = "Close canopy?";
const CLOSE_CONFIRM_ACCEPT: &str = "Close";
const QUIT_CONFIRM_TITLE: &str = "Quit canopy?";
const QUIT_CONFIRM_ACCEPT: &str = "Quit";

// Closing the only window and quitting both exit the app and kill every PTY, so both ask first.
// `on_accept` runs only when the user confirms.
fn confirm_exit(handle: &AppHandle, title: &str, accept: &str, on_accept: impl FnOnce() + Send + 'static) {
    let dialog = handle
        .dialog()
        .message(EXIT_CONFIRM_MESSAGE)
        .title(title)
        .buttons(MessageDialogButtons::OkCancelCustom(accept.into(), EXIT_CONFIRM_CANCEL.into()));
    let dialog = match handle.get_webview_window(MAIN_WINDOW) {
        Some(window) => dialog.parent(&window),
        None => dialog,
    };
    dialog.show(move |confirmed| {
        if confirmed {
            on_accept();
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Before anything spawns: adopt the login shell's PATH so `claude`/`gh` resolve even on GUI launch.
    shell_env::fix_path();
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .manage(pty::PtyManager::default())
        .manage(slack::SlackManager::default())
        .menu(menu::build)
        .on_menu_event(|handle, event| {
            if event.id() == menu::QUIT_ID {
                let quitting = handle.clone();
                confirm_exit(handle, QUIT_CONFIRM_TITLE, QUIT_CONFIRM_ACCEPT, move || quitting.exit(0));
            }
        })
        // The red button. Confirm with destroy(), not close(): close() would fire CloseRequested
        // again and re-prompt.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let closing = window.clone();
                confirm_exit(window.app_handle(), CLOSE_CONFIRM_TITLE, CLOSE_CONFIRM_ACCEPT, move || {
                    if let Err(e) = closing.destroy() {
                        eprintln!("failed to close window: {e}");
                    }
                });
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::load_settings,
            commands::save_settings,
            notepad::note_read,
            notepad::note_write,
            notepad::note_dir,
            pty::pty_ensure,
            pty::pty_attach,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
            pty::pty_live_ids,
            worktree::create_worktree,
            worktree::list_branches,
            worktree::worktree_status,
            worktree::remove_worktree,
            worktree::delete_branch,
            worktree::worktree_diff,
            worktree::worktree_file_diff,
            worktree::resolve_repo_root,
            worktree::discover_repos,
            worktree::branch_roots,
            editor::open_in_editor,
            worktree::current_branch,
            worktree::default_branch,
            github::worktree_pr,
            claude_session::latest_claude_session,
            deduce::deduce_worktree,
            slack::slack_set_credentials,
            slack::slack_set_watched,
            slack::slack_connect,
            slack::slack_disconnect,
            slack::slack_status,
            slack::slack_snapshot,
            slack::slack_refresh,
            slack::slack_list_conversations,
            slack::slack_init,
            slack::slack_permalink,
            pr_reviews::pr_reviews_fetch,
            auth::list_connections,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        // On the way out, stop everything we spawned. RunEvent::Exit covers both Cmd+Q and closing
        // the last window, and fires before the process goes away.
        .run(|handle, event| {
            if let tauri::RunEvent::Exit = event {
                handle.state::<pty::PtyManager>().kill_all();
            }
        });
}
