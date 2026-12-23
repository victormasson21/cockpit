//! slack.rs — Slack provider: OAuth, the Keychain user token and the Web API client that PR Reviews reads through.
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Mutex;
use crate::keychain::{KeyringStore, TokenStore};

pub const SLACK_KEYCHAIN_SERVICE: &str = "com.cockpit.app.slack";
pub const ACCOUNT_TOKEN: &str = "user_token";
pub const ACCOUNT_SECRET: &str = "client_secret";
// User-token scopes needed to list channels, read their messages and name the authors.
pub const SCOPES: &str = "channels:read,channels:history,groups:read,groups:history,users:read";

// Build the Slack OAuth authorize URL (user scopes go in `user_scope`).
pub fn authorize_url(client_id: &str, redirect_uri: &str) -> String {
    format!(
        "https://slack.com/oauth/v2/authorize?client_id={}&user_scope={}&redirect_uri={}",
        urlencoding::encode(client_id),
        urlencoding::encode(SCOPES),
        urlencoding::encode(redirect_uri),
    )
}

// Pull the `code` out of the loopback redirect's query string; surface an OAuth `error` if present.
pub fn parse_callback_code(query: &str) -> Result<String, String> {
    // `req.url()` is the full path+query (e.g. "/callback?code=…"); take everything after the first '?'.
    // Falls back to the whole string so a bare "?code=…" query still parses.
    let q = query.split_once('?').map(|(_, rest)| rest).unwrap_or(query);
    let mut code: Option<String> = None;
    for pair in q.split('&') {
        let mut it = pair.splitn(2, '=');
        let k = it.next().unwrap_or("");
        let v = it.next().unwrap_or("");
        match k {
            "code" => code = Some(urlencoding::decode(v).map(|c| c.into_owned()).unwrap_or_default()),
            "error" => return Err(format!("slack returned error: {v}")),
            _ => {}
        }
    }
    code.filter(|c| !c.is_empty()).ok_or_else(|| "no code in callback".into())
}

// Session state for the provider. Token + secret are NOT held here — they live in Keychain.
pub struct SlackState {
    pub client_id: Option<String>,
    pub connected: bool,
    pub user_name: Option<String>,
    // In-memory cache of user-id → display name, so each author is resolved only once.
    pub user_names: HashMap<String, String>,
}

impl Default for SlackState {
    fn default() -> Self {
        Self { client_id: None, connected: false, user_name: None, user_names: HashMap::new() }
    }
}

// Tauri-managed provider handle (mirrors PtyManager).
pub struct SlackManager {
    pub state: Mutex<SlackState>,
    pub store: Box<dyn TokenStore>,
}

impl Default for SlackManager {
    fn default() -> Self {
        Self {
            state: Mutex::new(SlackState::default()),
            store: Box::new(KeyringStore::new(SLACK_KEYCHAIN_SERVICE)),
        }
    }
}

// Shared HTTP agent with a hard per-request timeout: ureq's default has NO timeout, so a stalled
// socket (typical right after wake-from-sleep) would otherwise hang a refresh indefinitely.
fn http_agent() -> &'static ureq::Agent {
    static AGENT: std::sync::OnceLock<ureq::Agent> = std::sync::OnceLock::new();
    AGENT.get_or_init(|| ureq::AgentBuilder::new().timeout(std::time::Duration::from_secs(15)).build())
}

// One authenticated GET to the Slack Web API; treats `ok:false` as an error.
// On a 429 (rate limited) Slack sends a Retry-After header; we wait once and retry, so a transient
// throttle becomes a brief pause instead of a dropped conversation + error banner.
pub fn api_get(token: &str, method: &str, params: &[(&str, &str)]) -> Result<serde_json::Value, String> {
    let build = || {
        let mut req = http_agent()
            .get(&format!("https://slack.com/api/{method}"))
            .set("Authorization", &format!("Bearer {token}"));
        for (k, v) in params {
            req = req.query(k, v);
        }
        req
    };
    let resp = match build().call() {
        Ok(r) => r,
        // ureq surfaces non-2xx as Error::Status; honor Retry-After on 429 and retry once.
        Err(ureq::Error::Status(429, r)) => {
            let wait = r.header("Retry-After").and_then(|s| s.parse::<u64>().ok()).unwrap_or(1).min(30);
            std::thread::sleep(std::time::Duration::from_secs(wait));
            build().call().map_err(|e| e.to_string())?
        }
        Err(e) => return Err(e.to_string()),
    };
    let resp: serde_json::Value = resp.into_json().map_err(|e| e.to_string())?;
    if resp.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
        Ok(resp)
    } else {
        Err(resp.get("error").and_then(|v| v.as_str()).unwrap_or("slack api error").to_string())
    }
}

// Exchange an OAuth code for the user token; returns (user_token, user_name-ish display).
pub fn exchange_code(client_id: &str, client_secret: &str, code: &str, redirect_uri: &str) -> Result<(String, String), String> {
    let resp: serde_json::Value = http_agent()
        .post("https://slack.com/api/oauth.v2.access")
        .send_form(&[
            ("client_id", client_id),
            ("client_secret", client_secret),
            ("code", code),
            ("redirect_uri", redirect_uri),
        ])
        .map_err(|e| e.to_string())?
        .into_json()
        .map_err(|e| e.to_string())?;
    if !resp.get("ok").and_then(|v| v.as_bool()).unwrap_or(false) {
        return Err(resp.get("error").and_then(|v| v.as_str()).unwrap_or("oauth failed").to_string());
    }
    let token = resp.get("authed_user").and_then(|u| u.get("access_token")).and_then(|v| v.as_str())
        .ok_or("no user access_token in oauth response")?.to_string();
    let user_id = resp.get("authed_user").and_then(|u| u.get("id")).and_then(|v| v.as_str()).unwrap_or("").to_string();
    Ok((token, user_id))
}

use tauri::{AppHandle, Emitter, Manager, State};

// Lightweight status for the Settings UI (does the app know creds? is a token live?).
#[derive(Debug, Clone, Serialize)]
pub struct SlackStatus {
    pub connected: bool,
    #[serde(rename = "userName", skip_serializing_if = "Option::is_none")]
    pub user_name: Option<String>,
    #[serde(rename = "hasCredentials")]
    pub has_credentials: bool,
}

// One row for the channel picker.
#[derive(Debug, Clone, Serialize)]
pub struct ChannelMeta {
    pub id: String,
    pub name: String,
}

const REDIRECT_PORT_RANGE: std::ops::Range<u16> = 9000..9010;

// NOTE: plain (non-async) tauri commands run INLINE ON THE MACOS MAIN THREAD (webview IPC →
// WKURLSchemeHandler → command body), so any blocking work beachballs the whole app. Every
// command below that touches the network, the Keychain, or a subprocess is `(async)` — Tauri
// then runs it on the tokio pool instead. Memory-only commands stay sync.

// Store client_id in session state; persist client_secret to Keychain when provided.
#[tauri::command(async)]
pub fn slack_set_credentials(manager: State<SlackManager>, client_id: String, client_secret: Option<String>) -> Result<(), String> {
    if let Some(secret) = client_secret.filter(|s| !s.is_empty()) {
        manager.store.set(ACCOUNT_SECRET, &secret)?;
    }
    manager.state.lock().unwrap().client_id = Some(client_id);
    Ok(())
}

#[tauri::command(async)]
pub fn slack_status(manager: State<SlackManager>) -> SlackStatus {
    let st = manager.state.lock().unwrap();
    let has_credentials = st.client_id.is_some() && manager.store.get(ACCOUNT_SECRET).ok().flatten().is_some();
    SlackStatus { connected: st.connected, user_name: st.user_name.clone(), has_credentials }
}

// Build a picker row from a users.conversations list object.
pub fn list_row(c: &serde_json::Value) -> Option<ChannelMeta> {
    let id = c.get("id")?.as_str()?.to_string();
    let name = c.get("name").and_then(|v| v.as_str()).unwrap_or(&id).to_string();
    Some(ChannelMeta { id, name })
}

// List the channels the user is in, for the PR Reviews channel picker.
#[tauri::command(async)]
pub fn slack_list_channels(manager: State<SlackManager>) -> Result<Vec<ChannelMeta>, String> {
    let token = manager.store.get(ACCOUNT_TOKEN)?.ok_or("not connected")?;
    let resp = api_get(&token, "users.conversations", &[("types", "public_channel,private_channel"), ("limit", "200")])?;
    Ok(resp
        .get("channels")
        .and_then(|v| v.as_array())
        .map(|channels| channels.iter().filter_map(list_row).collect())
        .unwrap_or_default())
}

// Forget the token and mark disconnected.
#[tauri::command(async)]
pub fn slack_disconnect(manager: State<SlackManager>) -> Result<(), String> {
    manager.store.delete(ACCOUNT_TOKEN).ok();
    let mut st = manager.state.lock().unwrap();
    st.connected = false;
    st.user_name = None;
    Ok(())
}

// Start OAuth: bind a loopback callback server, return the authorize URL for the frontend to open.
#[tauri::command(async)]
pub fn slack_connect(app: AppHandle, manager: State<SlackManager>) -> Result<String, String> {
    let client_id = manager.state.lock().unwrap().client_id.clone().ok_or("set client_id first")?;
    let client_secret = manager.store.get(ACCOUNT_SECRET)?.ok_or("set client_secret first")?;
    // Bind the first free port in our small range so the redirect_uri is predictable for the Slack app config.
    let server = REDIRECT_PORT_RANGE
        .filter_map(|p| tiny_http::Server::http(("127.0.0.1", p)).ok().map(|s| (p, s)))
        .next()
        .ok_or("no free loopback port in 9000-9009")?;
    let (port, server) = server;
    let redirect_uri = format!("http://localhost:{port}/callback");
    let url = authorize_url(&client_id, &redirect_uri);

    // Background thread: wait for the redirect, exchange the code, store token.
    let app2 = app.clone();
    std::thread::spawn(move || {
        // ~2 min budget: tiny_http recv_timeout loop.
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(120);
        while std::time::Instant::now() < deadline {
            match server.recv_timeout(std::time::Duration::from_secs(2)) {
                Ok(Some(req)) => {
                    let code = parse_callback_code(req.url());
                    let body = match &code {
                        Ok(_) => "Connected to Slack. You can close this tab.",
                        Err(_) => "Slack connection failed. You can close this tab.",
                    };
                    let _ = req.respond(tiny_http::Response::from_string(body));
                    if let Ok(code) = code {
                        finish_connect(&app2, &client_id, &client_secret, &code, &redirect_uri);
                    }
                    return;
                }
                Ok(None) => continue,
                Err(_) => return,
            }
        }
    });
    Ok(url)
}

// Exchange code → token, persist, hydrate state, emit slack://connected.
fn finish_connect(app: &AppHandle, client_id: &str, client_secret: &str, code: &str, redirect_uri: &str) {
    let manager = app.state::<SlackManager>();
    match exchange_code(client_id, client_secret, code, redirect_uri) {
        Ok((token, user_id)) => {
            if manager.store.set(ACCOUNT_TOKEN, &token).is_err() {
                let _ = app.emit("slack://connected", serde_json::json!({ "connected": false, "error": "keychain write failed" }));
                return;
            }
            {
                let mut st = manager.state.lock().unwrap();
                st.connected = true;
                st.user_name = Some(user_id.clone());
            }
            let _ = app.emit("slack://connected", serde_json::json!({ "connected": true, "userName": user_id }));
        }
        Err(e) => {
            let _ = app.emit("slack://connected", serde_json::json!({ "connected": false, "error": e }));
        }
    }
}

// Resolve a user's display name via users.info; best-effort (falls back to the id upstream).
pub fn resolve_user_name(token: &str, user_id: &str) -> Option<String> {
    let resp = api_get(token, "users.info", &[("user", user_id)]).ok()?;
    let profile = resp.get("user").and_then(|u| u.get("profile"));
    profile
        .and_then(|p| p.get("display_name"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .or_else(|| profile.and_then(|p| p.get("real_name")).and_then(|v| v.as_str()).filter(|s| !s.is_empty()))
        .or_else(|| resp.get("user").and_then(|u| u.get("name")).and_then(|v| v.as_str()))
        .map(|s| s.to_string())
}

// Hydrate the provider from persisted config at startup.
#[tauri::command(async)]
pub fn slack_init(manager: State<SlackManager>, client_id: Option<String>) -> Result<(), String> {
    let connected = manager.store.get(ACCOUNT_TOKEN)?.is_some();
    let mut st = manager.state.lock().unwrap();
    st.client_id = client_id;
    st.connected = connected;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn authorize_url_includes_client_scopes_and_redirect() {
        let u = authorize_url("123.456", "http://localhost:9001/callback");
        assert!(u.starts_with("https://slack.com/oauth/v2/authorize?"));
        assert!(u.contains("client_id=123.456"));
        assert!(u.contains("user_scope=channels%3Aread")); // scopes are url-encoded
        assert!(u.contains("redirect_uri=http%3A%2F%2Flocalhost%3A9001%2Fcallback"));
    }

    #[test]
    fn parse_callback_extracts_code() {
        assert_eq!(parse_callback_code("?code=abc123&state=x").unwrap(), "abc123");
    }

    #[test]
    fn parse_callback_handles_real_request_url() {
        // tiny_http's req.url() is the full path+query, not a bare query string.
        assert_eq!(
            parse_callback_code("/callback?code=13566.abc.def&state=").unwrap(),
            "13566.abc.def"
        );
    }

    #[test]
    fn parse_callback_surfaces_error() {
        assert!(parse_callback_code("?error=access_denied").is_err());
    }

    #[test]
    fn parse_callback_missing_code_errors() {
        assert!(parse_callback_code("?state=only").is_err());
    }

    #[test]
    fn list_row_names_channels() {
        let row = list_row(&json!({ "id": "C1", "name": "general" })).unwrap();
        assert_eq!((row.id.as_str(), row.name.as_str()), ("C1", "general"));
    }

    #[test]
    fn list_row_falls_back_to_the_id_and_skips_rows_without_one() {
        assert_eq!(list_row(&json!({ "id": "C2" })).unwrap().name, "C2");
        assert!(list_row(&json!({ "name": "general" })).is_none());
    }
}
