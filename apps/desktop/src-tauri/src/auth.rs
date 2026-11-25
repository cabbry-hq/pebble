//! ChatGPT sign-in. OpenAI sends the browser back to the Codex CLI's callback,
//! `http://localhost:1455/auth/callback`, so Pebble listens there for that one
//! request while the writer signs in, then stops.

use std::io::{ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;

const PORT: u16 = 1455;
const CALLBACK: &str = "/auth/callback";
const SIGN_IN_WAIT: Duration = Duration::from_secs(10 * 60);
/// Each sign-in's number: a newer one ends an older one still waiting.
static ATTEMPT: AtomicU64 = AtomicU64::new(0);

const DONE_PAGE: &str = "<!doctype html><meta charset=utf-8><title>Pebble</title>\
<body style=\"font:16px system-ui;margin:4rem auto;max-width:28rem;text-align:center\">\
<h1 style=\"font-size:1.25rem\">Signed in to ChatGPT</h1><p>You can close this tab and go back to Pebble.</p>";

/// Open OpenAI's sign-in at `url` and resolve with the callback URL the browser comes back to.
#[tauri::command]
pub async fn catch_redirect(app: AppHandle, url: String) -> Result<String, String> {
    if !url.starts_with("https://auth.openai.com/") {
        return Err("That isn't OpenAI's sign-in page.".into());
    }
    let mine = ATTEMPT.fetch_add(1, Ordering::SeqCst) + 1;
    // Only the callback for this sign-in ends it: another request to that path can't.
    let state = query_value(&url, "state");
    // An earlier sign-in still waiting lets the port go within one of its checks.
    let mut listeners = Vec::new();
    for _ in 0..5 {
        listeners = bind();
        if !listeners.is_empty() {
            break;
        }
        pause(Duration::from_millis(120)).await;
    }
    if listeners.is_empty() {
        return Err("Port 1455 is busy: another ChatGPT sign-in (the Codex CLI?) is waiting there. Finish or close it, then try again.".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || wait(&listeners, mine, state.as_deref()))
        .await
        .map_err(|e| e.to_string())?
}

/// Browsers try "localhost" as IPv6 first on some machines, so listen on both.
fn bind() -> Vec<TcpListener> {
    ["127.0.0.1", "[::1]"]
        .iter()
        .filter_map(|ip| TcpListener::bind(format!("{ip}:{PORT}")).ok())
        .filter(|l| l.set_nonblocking(true).is_ok())
        .collect()
}

async fn pause(time: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(time)).await;
}

/// The value of `name` in `url`'s query, as it's written there.
fn query_value(url: &str, name: &str) -> Option<String> {
    let query = url.split_once('?')?.1.split('#').next()?;
    query.split('&').find_map(|pair| pair.strip_prefix(name)?.strip_prefix('=')).map(str::to_string)
}

fn wait(listeners: &[TcpListener], mine: u64, state: Option<&str>) -> Result<String, String> {
    let until = Instant::now() + SIGN_IN_WAIT;
    loop {
        if ATTEMPT.load(Ordering::SeqCst) != mine {
            return Err("A newer sign-in started.".into());
        }
        if Instant::now() > until {
            return Err("Sign-in took too long. Try again.".into());
        }
        for listener in listeners {
            match listener.accept() {
                Ok((stream, _)) => {
                    if let Some(path) = answer(stream, state) {
                        return Ok(format!("http://localhost:{PORT}{path}"));
                    }
                }
                Err(e) if e.kind() == ErrorKind::WouldBlock => {}
                Err(e) => return Err(e.to_string()),
            }
        }
        std::thread::sleep(Duration::from_millis(150));
    }
}

/// Answer one request: the callback for this sign-in gets a page saying it worked, and its path back.
fn answer(mut stream: TcpStream, state: Option<&str>) -> Option<String> {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let mut buf = [0u8; 8192];
    let n = stream.read(&mut buf).unwrap_or(0);
    let head = String::from_utf8_lossy(&buf[..n]);
    let path = head.lines().next()?.split(' ').nth(1)?.to_string();
    let found = path.starts_with(CALLBACK) && state.is_none_or(|s| query_value(&path, "state").as_deref() == Some(s));
    let (status, body) = if found { ("200 OK", DONE_PAGE) } else { ("404 Not Found", "") };
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    found.then_some(path)
}
