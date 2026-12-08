mod auth;
mod claude_session;
mod commands;
mod deduce;
mod editor;
mod git;
mod github;
mod keychain;
mod notepad;
mod pr_reviews;
mod pty;
mod settings;
mod shell_env;
mod slack;
mod worktree;

use tauri::{Manager, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

const CLOSE_CONFIRM_TITLE: &str = "Close canopy?";
const CLOSE_CONFIRM_MESSAGE: &str = "Running terminals will stop.";
const CLOSE_CONFIRM_ACCEPT: &str = "Close";
const CLOSE_CONFIRM_CANCEL: &str = "Cancel";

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
        // Closing the only window exits the app and kills every PTY, so ask first (Cmd+W, red button).
        // Confirm with destroy(), not close(): close() would fire CloseRequested again and re-prompt.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let closing = window.clone();
                window
                    .dialog()
                    .message(CLOSE_CONFIRM_MESSAGE)
                    .title(CLOSE_CONFIRM_TITLE)
                    .buttons(MessageDialogButtons::OkCancelCustom(
                        CLOSE_CONFIRM_ACCEPT.into(),
                        CLOSE_CONFIRM_CANCEL.into(),
                    ))
                    .parent(window)
                    .show(move |confirmed| {
                        if confirmed {
                            if let Err(e) = closing.destroy() {
                                eprintln!("failed to close window: {e}");
                            }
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
