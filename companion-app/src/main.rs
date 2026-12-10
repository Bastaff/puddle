#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::Duration;

use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, PhysicalPosition, Rect, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

const DEV: bool = option_env!("PUDDLE_DEV").is_some() || option_env!("JOULE_DEV").is_some();
const API: &str = if DEV { "127.0.0.1:4610" } else { "127.0.0.1:4600" };
const POPOVER: (f64, f64) = (328.0, 560.0);
const POPOVER_MARGIN: f64 = 14.0;
const ME: &str = if DEV { "http://127.0.0.1:4611/" } else { "http://127.0.0.1:4601/" };
const DATA: (&str, &str) = if DEV { (".puddle-dev", ".joule-dev") } else { (".puddle", ".joule") };
static LAUNCH: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
static MARKS: std::sync::Mutex<Vec<(&'static str, u128)>> = std::sync::Mutex::new(Vec::new());
fn mark(step: &'static str) {
    let ms = LAUNCH.get_or_init(std::time::Instant::now).elapsed().as_millis();
    if let Ok(mut m) = MARKS.lock() { if !m.iter().any(|(s, _)| *s == step) { m.push((step, ms)); } }
}
fn write_launch() {
    let Ok(mut m) = MARKS.lock() else { return };
    if m.is_empty() || m.iter().any(|(s, _)| *s == "written") { return; }
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let total = m.last().map(|x| x.1).unwrap_or(0);
    let run = format!("l{}", now % 1_000_000);
    let lines: String = m.iter().map(|(s, ms)| format!("{}\n", serde_json::json!({ "t": now - (total - ms), "view": "app", "run": run, "kind": "launch", "label": s, "ms": ms }))).collect();
    m.push(("written", 0));
    if let Some(d) = data_dir().map(|d| d.join("logs")) {
        let _ = std::fs::create_dir_all(&d);
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(d.join("perf.ndjson")) { use std::io::Write; let _ = f.write_all(lines.as_bytes()); }
    }
}

fn dev_mark() -> &'static str {
    if !DEV { return ""; }
    "(() => { if (window.top !== window) return; const put = () => { if (!document.documentElement) return requestAnimationFrame(put); const h = document.createElement('div'); h.setAttribute('aria-hidden', 'true'); h.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646'; const r = h.attachShadow({ mode: 'closed' }); r.innerHTML = '<div style=\"position:fixed;top:0;left:0;right:0;height:4px;background:repeating-linear-gradient(135deg,#ff6a00 0 10px,#ffb000 10px 20px)\"></div><div style=\"position:fixed;right:10px;bottom:10px;padding:2px 8px;border-radius:6px;background:#ff6a00;color:#fff;font:700 11px/16px -apple-system,system-ui,sans-serif;letter-spacing:.08em\">DEV</div>'; document.documentElement.appendChild(h); }; put(); })();"
}

fn data_dir() -> Option<std::path::PathBuf> {
    std::env::var("PUDDLE_DIR").or_else(|_| std::env::var("JOULE_DIR")).map(std::path::PathBuf::from).ok()
        .or_else(|| std::env::var("HOME").ok().map(|h| {
            let (new, old) = (std::path::Path::new(&h).join(DATA.0), std::path::Path::new(&h).join(DATA.1));
            if new.exists() || !old.exists() { new } else { old }
        }))
}

fn move_data_dir() {
    if std::env::var_os("PUDDLE_DIR").is_some() || std::env::var_os("JOULE_DIR").is_some() { return; }
    let Some(home) = std::env::var_os("HOME") else { return };
    let (new, old) = (std::path::Path::new(&home).join(DATA.0), std::path::Path::new(&home).join(DATA.1));
    let real = std::fs::symlink_metadata(&old).map(|m| m.is_dir()).unwrap_or(false);
    if !real || new.exists() { return; }
    match std::fs::rename(&old, &new) {
        Ok(()) => { if let Err(e) = std::os::unix::fs::symlink(DATA.0, &old) { eprintln!("puddle: moved {} but couldn't link it back: {e}", DATA.1); } }
        Err(e) => eprintln!("puddle: couldn't move {} to {} ({e}): staying there", DATA.1, DATA.0),
    }
}

fn theme_now() -> Option<tauri::Theme> {
    let t = data_dir().and_then(|d| std::fs::read_to_string(d.join("theme")).ok()).unwrap_or_default();
    match t.trim() { "light" => Some(tauri::Theme::Light), "dark" => Some(tauri::Theme::Dark), _ => None }
}

fn is_dark() -> bool {
    match theme_now() {
        Some(t) => t == tauri::Theme::Dark,
        None => std::process::Command::new("defaults").args(["read", "-g", "AppleInterfaceStyle"]).output().map(|o| o.status.success()).unwrap_or(false),
    }
}
fn page_color(dark: bool) -> tauri::window::Color {
    if dark { tauri::window::Color(0x17, 0x15, 0x1a, 255) } else { tauri::window::Color(0xf7, 0xf2, 0xe9, 255) }
}
fn paint_bg(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("view") { let _ = w.set_background_color(Some(page_color(is_dark()))); }
}

fn set_theme(mode: &str) {
    if !["auto", "light", "dark"].contains(&mode) { return; }
    if let Some(d) = data_dir() { let _ = std::fs::create_dir_all(&d); let _ = std::fs::write(d.join("theme"), mode); }
}

fn mac_dark() -> bool {
    std::process::Command::new("defaults").args(["read", "-g", "AppleInterfaceStyle"]).output().map(|o| o.status.success()).unwrap_or(false)
}
fn tray_icon(dark: bool) -> Image<'static> {
    if dark { Image::from_bytes(include_bytes!("../icons/tray-dark.png")).expect("tray icon") } else { Image::from_bytes(include_bytes!("../icons/tray-light.png")).expect("tray icon") }
}
#[cfg(target_os = "macos")]
fn bar_dark(app: &AppHandle) -> Option<bool> {
    use objc2_app_kit::{NSAppearanceCustomization, NSAppearanceNameAqua, NSAppearanceNameDarkAqua};
    use objc2_foundation::{MainThreadMarker, NSArray};
    let tray = app.tray_by_id("puddle")?;
    tray.with_inner_tray_icon(|t| {
        let mtm = MainThreadMarker::new()?;
        let button = t.ns_status_item()?.button(mtm)?;
        let names = unsafe { NSArray::from_slice(&[NSAppearanceNameAqua, NSAppearanceNameDarkAqua]) };
        let best = button.effectiveAppearance().bestMatchFromAppearancesWithNames(&names)?;
        Some(unsafe { best.isEqualToString(NSAppearanceNameDarkAqua) })
    }).ok().flatten()
}
#[cfg(not(target_os = "macos"))]
fn bar_dark(_: &AppHandle) -> Option<bool> { None }
static FRAMES: std::sync::Mutex<Vec<Image<'static>>> = std::sync::Mutex::new(Vec::new());
fn set_tray_frames(app: &AppHandle, data: &str) {
    use base64::Engine;
    let frames: Vec<Image<'static>> = data.split('.').filter_map(|f| base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(f).ok()).filter_map(|b| Image::from_bytes(&b).ok()).take(12).collect();
    let Some(first) = frames.first().cloned() else { return };
    *FRAMES.lock().unwrap() = frames;
    if let Some(tray) = app.tray_by_id("puddle") { let _ = tray.set_icon(Some(first)); let _ = tray.set_icon_as_template(false); }
}
fn animate_tray(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let mut i = 0usize;
        loop {
            let n = FRAMES.lock().unwrap().len();
            if n < 2 { std::thread::sleep(Duration::from_millis(500)); continue; }
            std::thread::sleep(Duration::from_millis(700));
            i = (i + 1) % n;
            let a = app.clone();
            let _ = app.run_on_main_thread(move || {
                let f = FRAMES.lock().unwrap().get(i).cloned();
                if let (Some(f), Some(tray)) = (f, a.tray_by_id("puddle")) { let _ = tray.set_icon(Some(f)); }
            });
        }
    });
}
fn watch_menu_bar(app: &AppHandle) {
    use std::sync::atomic::{AtomicU8, Ordering};
    static SHOWN: AtomicU8 = AtomicU8::new(2);
    animate_tray(app);
    let app = app.clone();
    std::thread::spawn(move || {
        let mut tick = 0u32;
        loop {
            std::thread::sleep(if tick == 0 { Duration::from_millis(400) } else { Duration::from_secs(2) });
            let due = tick % 5 == 0;
            tick += 1;
            let a = app.clone();
            let _ = app.run_on_main_thread(move || {
                let dark = bar_dark(&a).unwrap_or_else(mac_dark);
                let changed = SHOWN.swap(dark as u8, Ordering::Relaxed) != dark as u8;
                if changed && FRAMES.lock().unwrap().is_empty() {
                    if let Some(tray) = a.tray_by_id("puddle") { let _ = tray.set_icon(Some(tray_icon(dark))); let _ = tray.set_icon_as_template(false); }
                }
                if changed || due {
                    if let Some(w) = a.get_webview_window("popover") { let _ = w.eval(&format!("window.trayTick && window.trayTick({dark})")); }
                }
            });
        }
    });
}
fn watch_theme(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let mut last = theme_now();
        loop {
            std::thread::sleep(Duration::from_secs(1));
            let now = theme_now();
            if now == last { continue; }
            last = now;
            let a = app.clone();
            let _ = app.run_on_main_thread(move || {
                for w in a.webview_windows().values() {
                    let _ = w.set_theme(now);
                    let _ = w.eval("document.dispatchEvent(new Event('visibilitychange'))");
                }
                paint_bg(&a);
            });
        }
    });
}

mod seal { include!(concat!(env!("OUT_DIR"), "/seal.rs")); }
mod sign;
mod place;

const AGENT: &str = if DEV { "rip.puddle.mac.dev.collector" } else { "rip.puddle.mac.collector" };
const BUNDLE_ID: &str = if DEV { "rip.puddle.mac.dev" } else { "rip.puddle.mac" };
const AGENT_PLIST: u32 = 2;
static STOP: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
extern "C" fn on_term(_: libc::c_int) { STOP.store(true, std::sync::atomic::Ordering::SeqCst); }
fn stopping() -> bool { STOP.load(std::sync::atomic::Ordering::SeqCst) }

fn agent(op: &str) -> String {
    let v = sign::agent(op, &format!("{AGENT}.plist"));
    if let Some(e) = v["error"].as_str() { eprintln!("puddle: background collector {op}: {e}"); }
    v["status"].as_str().unwrap_or("unknown").to_string()
}

fn kickstart(restart: bool) {
    let target = format!("gui/{}/{AGENT}", unsafe { libc::getuid() });
    let mut c = std::process::Command::new("/bin/launchctl");
    c.arg("kickstart");
    if restart { c.arg("-k"); }
    let _ = c.arg(target).status();
}

fn status() -> Option<serde_json::Value> {
    local("GET", "/api/status").and_then(|b| serde_json::from_str(&b).ok())
}

fn same_app(st: &serde_json::Value, here: &Option<std::path::PathBuf>) -> bool {
    here.as_ref().is_some_and(|h| st["app"].as_str().is_some_and(|a| std::path::Path::new(a) == h.as_path()))
}

fn usable(st: &serde_json::Value, here: &Option<std::path::PathBuf>) -> bool {
    same_app(st, here) || st["app"].as_str().map(std::path::Path::new).is_some_and(|a| place::kind(a) == place::Kind::Permanent && place::is_ours(a, BUNDLE_ID))
}

fn become_collector(bundle: &std::path::Path) -> ! {
    use std::os::unix::process::CommandExt;
    eprintln!("puddle collector: running the installed copy instead");
    let e = std::process::Command::new(bundle.join("Contents/MacOS/joule")).arg0("joule").arg("--collector").exec();
    eprintln!("puddle collector: couldn't switch to the installed copy: {e}");
    std::process::exit(1);
}

fn installed_copy(start: &std::path::Path) -> Option<std::path::PathBuf> {
    let home = std::env::var_os("HOME").map(std::path::PathBuf::from).unwrap_or_default();
    place::replacement(start, place::live_bundle().as_deref(), &home, BUNDLE_ID).filter(|r| place::kind(r) == place::Kind::Permanent)
}

fn port_pid() -> Option<i32> {
    let port = API.rsplit(':').next()?;
    let o = std::process::Command::new("/usr/sbin/lsof").args(["-nP", "-t", &format!("-iTCP:{port}"), "-sTCP:LISTEN"]).output().ok()?;
    String::from_utf8_lossy(&o.stdout).lines().next()?.trim().parse().ok()
}

fn stop_helper() -> bool {
    if local("GET", "/api/choices").is_none() { return true; }
    local("POST", "/api/quit");
    for i in 0..40 {
        std::thread::sleep(Duration::from_millis(150));
        if local("GET", "/api/choices").is_none() { return true; }
        if i == 13 {
            if let Some(pid) = port_pid().filter(|p| place::is_helper(*p)) { eprintln!("puddle: stopping an old helper"); unsafe { libc::kill(pid, libc::SIGTERM); } }
        }
    }
    false
}

fn agents_off(bundle: &std::path::Path) -> bool {
    let script = bundle.join("Contents/Resources/app/plugin/bin/puddle");
    if DEV || !script.exists() { return true; }
    let mut c = std::process::Command::new("/bin/sh");
    c.env_clear();
    for k in PASS_ENV { if let Some(v) = std::env::var_os(k) { c.env(k, v); } }
    c.env("PATH", format!("{}:/usr/bin:/bin:/usr/sbin:/sbin", bundle.join("Contents/MacOS").display()));
    if let Some(d) = data_dir() { c.env("PUDDLE_DIR", d); }
    c.arg(&script).arg("off").stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).status().is_ok_and(|s| s.success())
}

#[derive(PartialEq)]
enum Moved { Stay, Replaced, Trashed, Elsewhere(std::path::PathBuf), Lost }

fn where_now(start: &Option<std::path::PathBuf>) -> Moved {
    let Some(start) = start else { return Moved::Stay };
    let live = place::live_bundle();
    let kind = live.as_deref().map_or(place::Kind::Gone, place::kind);
    if live.as_ref() == Some(start) && kind == place::Kind::Permanent { return Moved::Stay; }
    let home = std::env::var_os("HOME").map(std::path::PathBuf::from).unwrap_or_default();
    if place::replacement(start, live.as_deref(), &home, BUNDLE_ID).is_some() { return Moved::Replaced; }
    match (kind, live) {
        (place::Kind::Trash, _) => Moved::Trashed,
        (place::Kind::Permanent, Some(l)) => Moved::Elsewhere(l),
        _ => Moved::Lost,
    }
}

fn detach(bundle: &std::path::Path) {
    eprintln!("puddle: moved to the Bin; disconnecting");
    agents_off(bundle);
    local("POST", "/api/detach");
}

fn built_of(res: &std::path::Path) -> u64 {
    std::fs::read_to_string(res.join("companion").join("BUILT")).ok().and_then(|s| s.trim().parse().ok()).unwrap_or(0)
}

fn collector_main() -> ! {
    unsafe {
        libc::signal(libc::SIGTERM, on_term as extern "C" fn(libc::c_int) as libc::sighandler_t);
        libc::signal(libc::SIGINT, on_term as extern "C" fn(libc::c_int) as libc::sighandler_t);
    }
    move_data_dir();
    let start = place::live_bundle();
    if start.as_deref().map_or(place::Kind::Gone, place::kind) != place::Kind::Permanent {
        if let Some(r) = start.as_deref().and_then(installed_copy) { become_collector(&r); }
        eprintln!("puddle collector: this copy isn't installed; turning background counting off");
        agent("unregister");
        std::process::exit(0);
    }
    let mut backoff = 2u64;
    let mut checked = std::time::Instant::now();
    let mut seen = None;
    loop {
        if stopping() { std::process::exit(0); }
        let started = std::time::Instant::now();
        let mut child = match status() {
            Some(st) if same_app(&st, &start) || !st["collector"].as_bool().unwrap_or(false) => None,
            Some(_) => { eprintln!("puddle collector: a helper from another copy is running; replacing it"); stop_helper(); spawn_helper(true) }
            None => spawn_helper(true),
        };
        loop {
            std::thread::sleep(Duration::from_millis(250));
            if stopping() {
                if let Some(c) = child.as_mut() { local("POST", "/api/bye"); let _ = c.kill(); let _ = c.wait(); }
                std::process::exit(0);
            }
            if checked.elapsed() >= Duration::from_secs(30) {
                checked = std::time::Instant::now();
                let moved = where_now(&start);
                let sure = moved != Moved::Stay && seen == Some(std::mem::discriminant(&moved));
                seen = (moved != Moved::Stay).then(|| std::mem::discriminant(&moved));
                if sure {
                    if let (Moved::Trashed, Some(b)) = (&moved, place::live_bundle()) { detach(&b); }
                    if let Some(c) = child.as_mut() { local("POST", "/api/bye"); let _ = c.kill(); let _ = c.wait(); }
                    if moved == Moved::Trashed { agent("unregister"); std::process::exit(0); }
                    if let Some(r) = start.as_deref().and_then(installed_copy) { become_collector(&r); }
                    eprintln!("puddle collector: this copy of Puddle moved; starting again from where it is now");
                    std::process::exit(1);
                }
            }
            match child.as_mut() {
                Some(c) => if let Ok(Some(_)) = c.try_wait() { break; },
                None => { std::thread::sleep(Duration::from_secs(5)); if local("GET", "/api/choices").is_none() { break; } }
            }
        }
        if started.elapsed() > Duration::from_secs(600) { backoff = 2; }
        eprintln!("puddle collector: the helper stopped; starting it again in {backoff} s");
        for _ in 0..backoff * 4 { if stopping() { std::process::exit(0); } std::thread::sleep(Duration::from_millis(250)); }
        backoff = (backoff * 2).min(60);
    }
}

const GROUP: &str = if DEV { "QTZU933VL4.rip.puddle.mac.dev" } else { "QTZU933VL4.rip.puddle.mac" };
static SIGNER: std::sync::OnceLock<std::sync::Arc<sign::Signer>> = std::sync::OnceLock::new();

const PASS_ENV: [&str; 14] = ["HOME", "USER", "LOGNAME", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE", "CLAUDE_CONFIG_DIR", "CODEX_HOME", "XDG_CONFIG_HOME",
    "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY", "ANTHROPIC_API_KEY"];

fn seal_files(dir: &std::path::Path, rel: &str, out: &mut Vec<String>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with('.') { continue; }
        let r = if rel.is_empty() { name } else { format!("{rel}/{name}") };
        if e.path().is_dir() { seal_files(&e.path(), &r, out); } else { out.push(r); }
    }
}

fn seal_check(res: &std::path::Path) -> String {
    use sha2::{Digest, Sha256};
    let (mut edited, mut missing) = (0, 0);
    for (rel, want) in seal::SEAL {
        match std::fs::read(res.join(rel)) {
            Ok(b) => { if format!("{:x}", Sha256::digest(&b)) != *want { edited += 1; } }
            Err(_) => missing += 1,
        }
    }
    let mut have = Vec::new();
    seal_files(res, "", &mut have);
    let added = have.iter().filter(|f| !seal::SEAL.iter().any(|(r, _)| r == f)).count();
    if edited + missing + added == 0 { "ok".into() } else { format!("edited:{edited},missing:{missing},added:{added}") }
}

fn local(method: &str, path: &str) -> Option<String> {
    http(API, method, path, "")
}

fn http(host: &str, method: &str, path: &str, extra_headers: &str) -> Option<String> {
    let mut s = TcpStream::connect_timeout(&host.parse().ok()?, Duration::from_secs(2)).ok()?;
    s.set_read_timeout(Some(Duration::from_secs(20))).ok()?;
    write!(s, "{method} {path} HTTP/1.0\r\nHost: {host}\r\nx-puddle: 1\r\n{extra_headers}Content-Length: 0\r\nConnection: close\r\n\r\n").ok()?;
    let mut buf = String::new();
    s.read_to_string(&mut buf).ok()?;
    let (head, body) = buf.split_once("\r\n\r\n")?;
    let ok = head.split(' ').nth(1).is_some_and(|code| code.starts_with('2'));
    if !ok { eprintln!("puddle: {method} {path} -> {}", head.lines().next().unwrap_or("")); }
    ok.then(|| body.to_string())
}

fn ensure_services(_app: &AppHandle) -> Option<std::process::Child> {
    if local("GET", "/api/choices").is_some() {
        return None;
    }
    spawn_helper(false)
}

fn bundle_res() -> Option<std::path::PathBuf> {
    place::live_bundle().map(|b| b.join("Contents/Resources/app"))
        .or_else(|| std::env::current_exe().ok().and_then(|e| e.parent()?.parent().map(|c| c.join("Resources").join("app"))))
}

fn spawn_helper(collector: bool) -> Option<std::process::Child> {
    let res = bundle_res();
    let exe_dir = place::live_bundle().map(|b| b.join("Contents/MacOS"))
        .or_else(|| std::env::current_exe().ok().and_then(|e| e.parent().map(|p| p.to_path_buf())));
    if let (Some(res), Some(exe_dir)) = (res, exe_dir) {
        let server = res.join("companion").join("server.js");
        let node = exe_dir.join("node");
        if server.exists() && node.exists() {
            let path = format!("{}:/usr/bin:/bin:/usr/sbin:/sbin:{}", exe_dir.display(), std::env::var("PATH").unwrap_or_default());
            let log = data_dir();
            if let Some(l) = &log { let _ = std::fs::create_dir_all(l); }
            let out = log.and_then(|l| std::fs::OpenOptions::new().create(true).append(true).open(l.join("companion.log")).ok());
            let mut cmd = std::process::Command::new(&node);
            cmd.env_clear();
            for k in PASS_ENV { if let Some(v) = std::env::var_os(k) { cmd.env(k, v); } }
            cmd.arg("--disable-warning=ExperimentalWarning").arg("--disable-sigusr1").arg(&server)
                .env("PATH", path)
                .env("PUDDLE_PLUGIN_BIN", res.join("plugin").join("bin").join("puddle"))
                .env("PUDDLE_SIGNER", "pipe")
                .env("PUDDLE_COLLECTOR", if collector { "1" } else { "0" })
                .env("PUDDLE_COLLECTOR_LABEL", AGENT)
                .current_dir(&res);
            let seal = if DEV { "dev".to_string() } else { seal_check(&res) };
            cmd.env("PUDDLE_SEAL", &seal);
            if let Some(d) = data_dir() { cmd.env("PUDDLE_DIR", d); }
            if DEV {
                cmd.env("PORT", "4610").env("PUDDLE_DEV", "1");
                if let Some(site) = option_env!("PUDDLE_DEV_SITE") { cmd.env("PUDDLE_SERVICE_URL", site).env("PUDDLE_ALLOWED_URLS", site); }
            }
            let log_out = out.as_ref().and_then(|f| f.try_clone().ok());
            if let Some(f) = out { cmd.stderr(f); }
            cmd.stdout(std::process::Stdio::piped()).stdin(std::process::Stdio::piped());
            match cmd.spawn() {
                Ok(mut child) => {
                    let signer = SIGNER.get_or_init(|| sign::Signer::new(GROUP, seal.clone(), data_dir()));
                    signer.set_seal(seal);
                    if let (Some(o), Some(i)) = (child.stdout.take(), child.stdin.take()) { signer.serve(o, i, log_out); }
                    for _ in 0..40 { if local("GET", "/api/choices").is_some() { break; } std::thread::sleep(Duration::from_millis(150)); }
                    return Some(child);
                }
                Err(e) => eprintln!("puddle: couldn't start the local side: {e}"),
            }
            return None;
        }
    }
    let Some(script) = option_env!("PUDDLE_DEV_START").filter(|_| DEV || cfg!(debug_assertions)) else { eprintln!("puddle: the bundled helper is missing"); return None; };
    let path = format!("/opt/homebrew/bin:/usr/local/bin:{}", std::env::var("PATH").unwrap_or_default());
    match std::process::Command::new("node").arg(&script).env("PATH", path).output() {
        Ok(o) => eprintln!("puddle: started services: {}", String::from_utf8_lossy(&o.stdout).trim()),
        Err(e) => eprintln!("puddle: couldn't start services ({e})"),
    }
    None
}

fn later(app: &AppHandle, f: impl FnOnce(AppHandle) + Send + 'static) {
    let app = app.clone();
    std::thread::spawn(move || {
        let h = app.clone();
        let _ = app.run_on_main_thread(move || f(h));
    });
}

const SCHEMES: [&str; 2] = if DEV { ["puddle-dev", "joule-dev"] } else { ["puddle", "joule"] };

fn handle_link(app: &AppHandle, link: &str) {
    let Ok(u) = tauri::Url::parse(link) else { return };
    if !SCHEMES.contains(&u.scheme()) { return; }
    let get = |k: &str| u.query_pairs().find(|(key, _)| key == k).map(|(_, v)| v.into_owned()).unwrap_or_default();
    let enc = |v: String| v.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect::<String>();
    match u.host_str() {
        Some("pair") => show_main(app, &format!("/?app&pair={}&url={}", enc(get("code")), enc(get("url")))),
        Some("join") => show_main(app, &format!("/?app&join={}", enc(get("code")))),
        _ => {}
    }
}

static SPLASHED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
fn splash(b: WebviewWindowBuilder<'_, tauri::Wry, AppHandle>) -> WebviewWindowBuilder<'_, tauri::Wry, AppHandle> {
    if SPLASHED.swap(true, std::sync::atomic::Ordering::Relaxed) { return b; }
    let svg = |s: &str| serde_json::to_string(s).unwrap_or_default();
    let opened = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    b.initialization_script(format!("{}({}, {}, {opened});", include_str!("../splash.js").trim_end(),
            svg(include_str!("../../assets/logo/logo-light.svg")), svg(include_str!("../../assets/logo/logo-dark.svg"))))
}

fn just_updated(app: &AppHandle) -> bool {
    let built = app.path().resource_dir().ok().and_then(|d| std::fs::read_to_string(d.join("app/companion/BUILT")).ok()).unwrap_or_default();
    let Some(seen) = data_dir().map(|d| d.join("started-build")) else { return false };
    let last = std::fs::read_to_string(&seen).ok();
    let _ = std::fs::write(&seen, built.trim());
    last.map_or(true, |l| l.trim() != built.trim())
}

fn url(path: &str) -> WebviewUrl {
    WebviewUrl::External(format!("http://{API}{path}").parse().expect("valid url"))
}

fn on_action(app: &AppHandle) -> impl Fn(&tauri::Url) -> bool + Send + 'static {
    let app = app.clone();
    move |url: &tauri::Url| {
        let Some(action) = url.path().strip_prefix("/__puddle/").or_else(|| url.path().strip_prefix("/__joule/")) else { return true };
        if !action.starts_with("tray_") { eprintln!("puddle: action {action}"); }
        let app = app.clone();
        let action = action.to_string();
        let history = url.query_pairs().any(|(k, v)| k == "history" && v == "1");
        if action == "uninstall" || action == "move_to_applications" {
            std::thread::spawn(move || {
                let r = if action == "uninstall" { uninstall(&app, history) } else { move_to_applications(&app) };
                eprintln!("puddle: {action}: {r}");
                let h = app.clone();
                let _ = app.run_on_main_thread(move || {
                    if let Some(w) = h.get_webview_window("main") { let _ = w.eval(&format!("window.puddleNative && window.puddleNative({r})")); }
                });
            });
            return false;
        }
        let _ = app.clone().run_on_main_thread(move || match action.as_str() {
            "onboarding_done" => onboarding_done(app),
            "open_settings" => open_settings(app),
            "open_account" => open_view(&app, &format!("{ME}go?to=%2Fsettings")),
            "open_dashboard" => open_dashboard(app),
            "open_report" => open_view(&app, &format!("{ME}mac#report")),
            t if t.starts_with("tray_") => set_tray_frames(&app, &t[5..]),
            "open_me" => open_me(&app),
            "connect" => connect_in_browser(),
            t if t.starts_with("theme_") => set_theme(&t[6..]),
            "splash_done" => { mark("drawn"); write_launch(); paint_bg(&app) }
            "quit" => app.exit(0),
            "uninstall_finish" => {
                if let Some(b) = place::live_bundle().filter(|b| place::kind(b) == place::Kind::Permanent) {
                    let v = sign::trash(&b.to_string_lossy());
                    if let Some(e) = v["error"].as_str() { eprintln!("puddle: couldn't move Puddle to the Bin: {e}"); }
                }
                app.exit(0)
            }
            "close_main" => if let Some(w) = app.get_webview_window("main") { let _ = w.hide(); },
            "hide_popover" => if let Some(w) = app.get_webview_window("popover") { let _ = w.hide(); },
            t if t.starts_with("popover_h_") => if let (Some(w), Ok(h)) = (app.get_webview_window("popover"), t[10..].parse::<f64>()) {
                let _ = w.set_size(tauri::LogicalSize::new(POPOVER.0, h.clamp(240.0, 900.0)));
            },
            _ => eprintln!("puddle: unknown action"),
        });
        false
    }
}

fn main_window(app: &AppHandle) -> WebviewWindow {
    if let Some(w) = app.get_webview_window("main") {
        return w;
    }
    let w = splash(WebviewWindowBuilder::new(app, "main", url("/?app")))
        .on_navigation(on_action(app))
        .title(if DEV { "Puddle Dev" } else { "Puddle" })
        .initialization_script(dev_mark())
        .theme(theme_now())
        .inner_size(440.0, 760.0)
        .resizable(true)
        .build()
        .expect("main window");
    let hide = w.clone();
    w.on_window_event(move |e| {
        if let WindowEvent::CloseRequested { api, .. } = e {
            api.prevent_close();
            let _ = hide.hide();
        }
    });
    w
}

fn show_main(app: &AppHandle, path: &str) {
    let w = main_window(app);
    if path != "/?app" {
        let _ = w.navigate(format!("http://{API}{path}").parse().expect("valid url"));
    }
    let _ = w.show();
    let _ = w.set_focus();
}

fn popover(app: &AppHandle) -> WebviewWindow {
    if let Some(w) = app.get_webview_window("popover") {
        return w;
    }
    let w = WebviewWindowBuilder::new(app, "popover", WebviewUrl::External(format!("{ME}popover?app").parse().expect("valid url")))
        .initialization_script(dev_mark())
        .on_navigation(on_action(app))
        .inner_size(POPOVER.0, POPOVER.1)
        .theme(theme_now())
        .transparent(true)
        .shadow(false)
        .decorations(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .build()
        .expect("popover window");
    let me = w.clone();
    w.on_window_event(move |e| {
        if let WindowEvent::Focused(false) = e {
            let _ = me.hide();
        }
    });
    w
}

fn toggle_popover(app: &AppHandle, rect: Rect) {
    let w = popover(app);
    if w.is_visible().unwrap_or(false) {
        let _ = w.hide();
        return;
    }
    let scale = w.scale_factor().unwrap_or(2.0);
    let pos = rect.position.to_physical::<f64>(scale);
    let size = rect.size.to_physical::<f64>(scale);
    let width = POPOVER.0 * scale;
    let _ = w.set_position(PhysicalPosition::new((pos.x + size.width / 2.0 - width / 2.0).max(0.0), pos.y + size.height + (4.0 - POPOVER_MARGIN) * scale));
    let _ = w.eval("window.puddleRefresh && window.puddleRefresh()");
    let _ = w.show();
    let _ = w.set_focus();
}

fn onboarding_done(app: AppHandle) {
    set_open_at_login(&app, true);
    update_title(&app);
    let Some(w) = app.get_webview_window("main").filter(|w| w.is_visible().unwrap_or(false)) else { open_me(&app); return };
    let (Ok(p0), Ok(s0)) = (w.outer_position(), w.inner_size()) else { let _ = w.hide(); open_me(&app); return };
    let to = me_frame(&w, p0, s0);
    std::thread::spawn(move || {
        let steps = 26;
        for i in 1..=steps {
            let e = 1.0 - (1.0 - i as f64 / steps as f64).powi(3);
            let mix = |a: f64, b: f64| a + (b - a) * e;
            let _ = w.set_position(PhysicalPosition::new(mix(p0.x as f64, to.0 as f64).round() as i32, mix(p0.y as f64, to.1 as f64).round() as i32));
            let _ = w.set_size(tauri::PhysicalSize::new(mix(s0.width as f64, to.2 as f64).round() as u32, mix(s0.height as f64, to.3 as f64).round() as u32));
            std::thread::sleep(std::time::Duration::from_millis(16));
        }
        let a = app.clone();
        let _ = app.run_on_main_thread(move || open_view_at(&a, &format!("{ME}?hello"), Some(to)));
        std::thread::sleep(std::time::Duration::from_millis(400));
        let _ = w.hide();
        let _ = w.set_size(s0);
        let _ = w.set_position(p0);
    });
}

fn me_frame(w: &WebviewWindow, p0: PhysicalPosition<i32>, s0: tauri::PhysicalSize<u32>) -> (i32, i32, u32, u32) {
    if let Some(f) = saved_place(w) { return f; }
    let scale = w.scale_factor().unwrap_or(2.0);
    let (mut width, mut height, bar, pad) = (1240.0 * scale, 860.0 * scale, 28.0 * scale, 24.0 * scale);
    let (cx, cy) = (p0.x as f64 + s0.width as f64 / 2.0, p0.y as f64 + (s0.height as f64 + bar) / 2.0);
    let Ok(Some(m)) = w.current_monitor() else { return ((cx - width / 2.0) as i32, (cy - height / 2.0) as i32, width as u32, height as u32) };
    let a = m.work_area();
    let (ax, ay, aw, ah) = (a.position.x as f64, a.position.y as f64, a.size.width as f64, a.size.height as f64);
    width = width.min(aw - 2.0 * pad);
    height = height.min(ah - 2.0 * pad - bar);
    let x = (cx - width / 2.0).clamp(ax + pad, ax + aw - pad - width);
    let y = (cy - (height + bar) / 2.0).clamp(ay + pad, ay + ah - pad - height - bar);
    (x.round() as i32, y.round() as i32, width.round() as u32, height.round() as u32)
}

fn read_place() -> Option<serde_json::Value> {
    std::fs::read_to_string(data_dir()?.join("window.json")).ok().and_then(|s| serde_json::from_str(&s).ok())
}
fn save_place(w: &WebviewWindow, open: bool) {
    let Some(file) = data_dir().map(|d| d.join("window.json")) else { return };
    let mut v = read_place().filter(|v| v.is_object()).unwrap_or_else(|| serde_json::json!({}));
    if open {
        if let (Ok(p), Ok(s)) = (w.outer_position(), w.inner_size()) {
            v["x"] = p.x.into(); v["y"] = p.y.into(); v["w"] = s.width.into(); v["h"] = s.height.into();
        }
    }
    v["open"] = open.into();
    let _ = std::fs::write(file, v.to_string());
}
fn on_screen(w: &WebviewWindow, x: i64, y: i64) -> bool {
    w.available_monitors().unwrap_or_default().iter().any(|m| {
        let (p, s) = (m.position(), m.size());
        x + 40 >= p.x as i64 && x + 40 < p.x as i64 + s.width as i64 && y + 10 >= p.y as i64 && y + 10 < p.y as i64 + s.height as i64
    })
}
fn saved_place(w: &WebviewWindow) -> Option<(i32, i32, u32, u32)> {
    let v = read_place()?;
    let (x, y, width, height) = (v["x"].as_i64()?, v["y"].as_i64()?, v["w"].as_u64()?, v["h"].as_u64()?);
    on_screen(w, x, y).then_some((x as i32, y as i32, width as u32, height as u32))
}
fn restore_place(w: &WebviewWindow) {
    let Some(v) = read_place() else { return };
    let (Some(x), Some(y), Some(width), Some(height)) = (v["x"].as_i64(), v["y"].as_i64(), v["w"].as_u64(), v["h"].as_u64()) else { return };
    let _ = w.set_size(tauri::PhysicalSize::new(width as u32, height as u32));
    if on_screen(w, x, y) { let _ = w.set_position(PhysicalPosition::new(x as i32, y as i32)); }
}

fn open_view(app: &AppHandle, url: &str) { open_view_at(app, url, None); }

fn open_view_at(app: &AppHandle, url: &str, frame: Option<(i32, i32, u32, u32)>) {
    if let Some(p) = app.get_webview_window("popover") {
        let _ = p.hide();
    }
    let Ok(target) = url.parse::<tauri::Url>() else { return };
    mark("window");
    let w = match app.get_webview_window("view") {
        Some(w) => { let _ = w.navigate(target); w }
        None => match splash(WebviewWindowBuilder::new(app, "view", WebviewUrl::External(target)).background_color(page_color(is_dark())))
            .on_navigation(on_action(app))
            .title(if DEV { "Puddle Dev" } else { "Puddle" })
        .initialization_script(dev_mark())
            .theme(theme_now())
            .inner_size(1240.0, 860.0)
            .min_inner_size(420.0, 500.0)
            .background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled)
            .visible(false)
            .build()
        {
            Ok(w) => {
                restore_place(&w);
                let me = w.clone();
                w.on_window_event(move |e| match e {
                    WindowEvent::Moved(_) | WindowEvent::Resized(_) => save_place(&me, true),
                    WindowEvent::CloseRequested { .. } => save_place(&me, false),
                    WindowEvent::ThemeChanged(_) => { let _ = me.set_background_color(Some(page_color(is_dark()))); }
                    _ => {}
                });
                w
            }
            Err(e) => { eprintln!("puddle: window: {e}"); return; }
        },
    };
    if let Some((x, y, width, height)) = frame {
        let _ = w.set_size(tauri::PhysicalSize::new(width, height));
        let _ = w.set_position(PhysicalPosition::new(x, y));
    }
    let _ = w.show();
    let _ = w.set_focus();
    save_place(&w, true);
}

fn open_me(app: &AppHandle) { open_view(app, ME); }


fn open_dashboard(app: AppHandle) { open_view(&app, &format!("{ME}go?to=team")); }

fn connect_in_browser() {
    let service = local("GET", "/api/status")
        .and_then(|b| serde_json::from_str::<serde_json::Value>(&b).ok())
        .and_then(|v| v["service"].as_str().map(str::to_string))
        .filter(|u| u.starts_with("https://") || u.starts_with("http://127.0.0.1:") || u.starts_with("http://localhost:"));
    let Some(service) = service else { eprintln!("puddle: no service address to connect to"); return };
    let _ = std::process::Command::new("open").arg(format!("{}/get?connect=1", service.trim_end_matches('/'))).spawn();
}

fn open_settings(app: AppHandle) {
    open_view(&app, &format!("{ME}mac"));
}

fn update_title(app: &AppHandle) {
    if let Some(tray) = app.tray_by_id("puddle") {
        let _ = tray.set_title(if DEV { Some("DEV") } else { None });
    }
}

struct LoginItem(CheckMenuItem<tauri::Wry>);

const OLD_LOGIN: [&str; 2] = ["Puddle", "Joule"];

fn launch_agents() -> Option<std::path::PathBuf> {
    std::env::var_os("HOME").map(|h| std::path::Path::new(&h).join("Library/LaunchAgents"))
}

fn fallback_login() -> Option<std::path::PathBuf> { launch_agents().map(|d| d.join(format!("{BUNDLE_ID}.login.plist"))) }

fn old_login_items() -> bool {
    if DEV { return false; }
    let uid = unsafe { libc::getuid() };
    let me = unsafe { libc::getpid() };
    let mut was_on = false;
    for label in OLD_LOGIN {
        if let Some(f) = launch_agents().map(|d| d.join(format!("{label}.plist"))).filter(|f| f.exists()) {
            was_on = true;
            if let Err(e) = std::fs::remove_file(&f) { eprintln!("puddle: couldn't remove the old login item {label}: {e}"); }
        }
        let Ok(o) = std::process::Command::new("/bin/launchctl").arg("print").arg(format!("gui/{uid}/{label}")).output() else { continue };
        if !o.status.success() { continue; }
        was_on = true;
        let pid = String::from_utf8_lossy(&o.stdout).lines().find_map(|l| l.trim().strip_prefix("pid = ").and_then(|p| p.trim().parse::<i32>().ok()));
        if pid == Some(me) { continue; }
        let _ = std::process::Command::new("/bin/launchctl").arg("bootout").arg(format!("gui/{uid}/{label}")).status();
    }
    was_on
}

fn login_now() -> bool {
    if DEV { return false; }
    match sign::login("status")["status"].as_str() {
        Some("enabled") => true,
        Some("unsupported") => fallback_login().is_some_and(|f| f.exists()),
        _ => false,
    }
}

fn set_open_at_login(app: &AppHandle, on: bool) -> bool {
    if DEV { return !on; }
    let on = on && place::live_bundle().is_some_and(|b| place::kind(&b) == place::Kind::Permanent);
    let v = sign::login(if on { "register" } else { "unregister" });
    if let Some(e) = v["error"].as_str() { eprintln!("puddle: open at login: {e}"); }
    if v["status"].as_str() == Some("unsupported") {
        if let Some(f) = fallback_login() {
            if on {
                let plist = format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\"><dict><key>Label</key><string>{BUNDLE_ID}.login</string><key>ProgramArguments</key><array><string>/usr/bin/open</string><string>-b</string><string>{BUNDLE_ID}</string></array><key>RunAtLoad</key><true/></dict></plist>\n");
                let _ = f.parent().map(std::fs::create_dir_all);
                if let Err(e) = std::fs::write(&f, plist) { eprintln!("puddle: open at login: {e}"); }
            } else { let _ = std::fs::remove_file(&f); }
        }
    }
    let now = login_now();
    if let Some(item) = app.try_state::<LoginItem>() { let _ = item.0.set_checked(now); }
    now == on
}

fn on_main<T: Send + 'static>(app: &AppHandle, f: impl FnOnce(&AppHandle) -> T + Send + 'static) -> Option<T> {
    let (tx, rx) = std::sync::mpsc::channel();
    let h = app.clone();
    app.run_on_main_thread(move || { let _ = tx.send(f(&h)); }).ok()?;
    rx.recv_timeout(Duration::from_secs(10)).ok()
}

fn relaunch(bundle: &std::path::Path) {
    let _ = std::process::Command::new("/bin/sh").arg("-c")
        .arg(format!("sleep 1; /usr/bin/open -n \"{}\"", bundle.display().to_string().replace('"', "\\\""))).spawn();
}

fn forget_everything() -> bool {
    let Some(home) = std::env::var_os("HOME").map(std::path::PathBuf::from) else { return false };
    let mut ok = true;
    let mut dirs: Vec<std::path::PathBuf> = data_dir().into_iter().collect();
    if std::env::var_os("PUDDLE_DIR").is_none() && std::env::var_os("JOULE_DIR").is_none() { dirs.push(home.join(DATA.0)); dirs.push(home.join(DATA.1)); }
    for d in dirs {
        match std::fs::symlink_metadata(&d) {
            Ok(m) if m.file_type().is_symlink() => ok &= std::fs::remove_file(&d).is_ok(),
            Ok(_) => ok &= std::fs::remove_dir_all(&d).is_ok(),
            Err(_) => {}
        }
    }
    let lib = home.join("Library");
    for p in [lib.join("Caches").join(BUNDLE_ID), lib.join("WebKit").join(BUNDLE_ID), lib.join("HTTPStorages").join(BUNDLE_ID),
        lib.join("HTTPStorages").join(format!("{BUNDLE_ID}.binarycookies")), lib.join("Application Support").join(BUNDLE_ID),
        lib.join("Saved Application State").join(format!("{BUNDLE_ID}.savedState"))] {
        if p.is_dir() { let _ = std::fs::remove_dir_all(&p); } else if p.exists() { let _ = std::fs::remove_file(&p); }
    }
    let _ = std::process::Command::new("/usr/bin/defaults").args(["delete", BUNDLE_ID]).stderr(std::process::Stdio::null()).status();
    let k = sign::forget(GROUP);
    if let Some(e) = k["error"].as_str() { eprintln!("puddle: couldn't delete this Mac's key: {e}"); }
    ok && k["ok"].as_bool().unwrap_or(false)
}

fn uninstall(app: &AppHandle, history: bool) -> serde_json::Value {
    STOP.store(true, std::sync::atomic::Ordering::SeqCst);
    let mut steps = serde_json::Map::new();
    let bg = agent("unregister");
    steps.insert("background".into(), matches!(bg.as_str(), "off" | "missing" | "unsupported").into());
    let child = app.try_state::<Companion>().and_then(|s| s.0.lock().ok().and_then(|mut g| g.take()));
    if let Some(mut c) = child { local("POST", "/api/bye"); let _ = c.kill(); let _ = c.wait(); }
    steps.insert("helper".into(), stop_helper().into());
    old_login_items();
    steps.insert("login".into(), on_main(app, |a| set_open_at_login(a, false)).unwrap_or(false).into());
    if history { steps.insert("history".into(), forget_everything().into()); }
    let ok = steps.values().all(|v| v.as_bool() == Some(true));
    if !ok { eprintln!("puddle: remove: {}", serde_json::Value::Object(steps.clone())); }
    serde_json::json!({ "native": "uninstall", "ok": ok, "steps": steps })
}

fn move_to_applications(app: &AppHandle) -> serde_json::Value {
    let fail = |why: String| { eprintln!("puddle: move to Applications: {why}"); serde_json::json!({ "native": "move", "ok": false }) };
    let Some(here) = place::live_bundle() else { return fail("no bundle".into()) };
    let Some(home) = std::env::var_os("HOME").map(std::path::PathBuf::from) else { return fail("no home".into()) };
    let Some(name) = here.file_name().map(|n| n.to_os_string()) else { return fail("no name".into()) };
    let original = std::path::PathBuf::from(sign::original(&here.to_string_lossy()));
    let dir = [std::path::PathBuf::from("/Applications"), home.join("Applications")].into_iter().find(|d| {
        if !d.exists() && d.starts_with(&home) { let _ = std::fs::create_dir_all(d); }
        d.is_dir() && place::writable(d)
    });
    let Some(dir) = dir else { return fail("no writable Applications folder".into()) };
    let dest = dir.join(&name);
    if dest != original && dest != here {
        let tmp = dir.join(format!(".{}.moving", name.to_string_lossy()));
        let _ = std::fs::remove_dir_all(&tmp);
        let copied = std::process::Command::new("/usr/bin/ditto").arg(&here).arg(&tmp).status().is_ok_and(|s| s.success());
        if !copied { let _ = std::fs::remove_dir_all(&tmp); return fail("copy failed".into()); }
        let mut v = std::process::Command::new("/usr/bin/codesign");
        v.args(["--verify", "--deep", "--strict"]);
        if !DEV { v.arg(format!("-R=anchor apple generic and certificate leaf[subject.OU] = \"{}\"", GROUP.split('.').next().unwrap_or(""))); }
        if !v.arg(&tmp).stderr(std::process::Stdio::null()).status().is_ok_and(|s| s.success()) { let _ = std::fs::remove_dir_all(&tmp); return fail("the copy's signature didn't check out".into()); }
        if dest.exists() {
            agent("unregister");
            stop_helper();
            let t = sign::trash(&dest.to_string_lossy());
            if !t["ok"].as_bool().unwrap_or(false) { let _ = std::fs::remove_dir_all(&tmp); return fail(format!("couldn't move the old copy to the Bin: {}", t["error"])); }
        }
        if let Err(e) = std::fs::rename(&tmp, &dest) { let _ = std::fs::remove_dir_all(&tmp); return fail(format!("{e}")); }
        let _ = std::process::Command::new("/usr/bin/xattr").args(["-dr", "com.apple.quarantine"]).arg(&dest).stderr(std::process::Stdio::null()).status();
        if original.exists() && original != dest && original.parent().is_some_and(place::writable) && place::kind(&original) != place::Kind::Permanent {
            let t = sign::trash(&original.to_string_lossy());
            if let Some(e) = t["error"].as_str() { eprintln!("puddle: couldn't move the downloaded copy to the Bin: {e}"); }
        }
    }
    relaunch(&dest);
    let h = app.clone();
    std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(300)); h.exit(0); });
    serde_json::json!({ "native": "move", "ok": true })
}

fn reconcile(here: &Option<std::path::PathBuf>) -> String {
    let foreign = status().is_some_and(|st| !usable(&st, here));
    let mut s = agent("status");
    if s == "unsupported" { if foreign { stop_helper(); } return s; }
    let stamp = data_dir().map(|d| d.join("agent-registered"));
    let want = format!("{}\n{AGENT_PLIST}", here.as_ref().map(|h| h.display().to_string()).unwrap_or_default());
    let changed = stamp.as_ref().and_then(|f| std::fs::read_to_string(f).ok()).map_or(true, |had| had.trim() != want.trim());
    if foreign || changed || s != "enabled" {
        if foreign { eprintln!("puddle: the helper running belongs to another copy of Puddle; taking over"); }
        if (foreign || changed) && matches!(s.as_str(), "enabled" | "approval") { agent("unregister"); }
        if foreign { stop_helper(); }
        s = agent("register");
        if s == "enabled" { if let Some(f) = &stamp { let _ = f.parent().map(std::fs::create_dir_all); let _ = std::fs::write(f, &want); } }
    }
    s
}

struct Companion(std::sync::Mutex<Option<std::process::Child>>);

fn any_window_visible(app: &AppHandle) -> bool {
    ["view", "main", "popover"].iter().any(|l| app.get_webview_window(l).and_then(|w| w.is_visible().ok()).unwrap_or(false))
}

struct UpdateMenu { menu: Menu<tauri::Wry>, item: MenuItem<tauri::Wry>, shown: std::sync::Mutex<Option<String>> }
struct CheckItem(MenuItem<tauri::Wry>);

fn check_now(app: &AppHandle) {
    let Some(item) = app.try_state::<CheckItem>() else { return };
    let _ = item.0.set_text("Checking for updates…");
    let _ = item.0.set_enabled(false);
    let h = app.clone();
    std::thread::spawn(move || {
        let v = local("POST", "/api/update/check").and_then(|b| serde_json::from_str::<serde_json::Value>(&b).ok());
        let say = match &v {
            None => "Couldn't check: try again later".to_string(),
            Some(v) if v["available"].as_bool().unwrap_or(false) => format!("Puddle {} is ready to install", v["latest"].as_str().unwrap_or("")),
            Some(v) => format!("Up to date (Puddle {})", v["current"].as_str().unwrap_or("")),
        };
        if v.as_ref().is_some_and(|v| v["available"].as_bool().unwrap_or(false)) { check_update(&h); }
        let h2 = h.clone();
        let _ = h.run_on_main_thread(move || if let Some(item) = h2.try_state::<CheckItem>() { let _ = item.0.set_text(&say); let _ = item.0.set_enabled(true); });
        std::thread::sleep(Duration::from_secs(20));
        let h3 = h.clone();
        let _ = h.run_on_main_thread(move || if let Some(item) = h3.try_state::<CheckItem>() { let _ = item.0.set_text("Check for updates…"); });
    });
}

fn check_update(app: &AppHandle) {
    let Some(v) = local("GET", "/api/update").and_then(|b| serde_json::from_str::<serde_json::Value>(&b).ok()) else { return };
    if !v["available"].as_bool().unwrap_or(false) { return; }
    if v["autoDue"].as_bool().unwrap_or(false) && !any_window_visible(app) {
        std::thread::spawn(|| { local("POST", "/api/update/install"); });
        return;
    }
    let latest = v["latest"].as_str().unwrap_or("").to_string();
    let Some(st) = app.try_state::<UpdateMenu>() else { return };
    let mut shown = st.shown.lock().unwrap();
    if shown.as_deref() == Some(latest.as_str()) { return; }
    let first = shown.is_none();
    *shown = Some(latest);
    drop(shown);
    let h = app.clone();
    let _ = app.run_on_main_thread(move || {
        let st = h.state::<UpdateMenu>();
        if first { let _ = st.menu.insert(&st.item, 0); }
        use tauri_plugin_notification::NotificationExt;
        let _ = h.notification().builder().title("A new Puddle is ready")
            .body("Click ✱ in the menu bar, then Install. It takes a minute.").show();
    });
}

fn main() {
    if std::env::args().any(|a| a == "--check-seal") {
        let res = std::env::current_exe().ok().and_then(|e| e.parent()?.parent().map(|c| c.join("Resources").join("app")));
        let r = res.map(|r| seal_check(&r)).unwrap_or_else(|| "missing".into());
        println!("{r}");
        std::process::exit(if r == "ok" { 0 } else { 1 });
    }
    if std::env::args().any(|a| a == "--collector") { collector_main(); }
    mark("start");
    if std::env::args().any(|a| a == "--remove-collector") { println!("{}", agent("unregister")); std::process::exit(0); }
    move_data_dir();
    let here = place::live_bundle();
    let settled = here.as_deref().is_some_and(|b| place::kind(b) == place::Kind::Permanent);
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let links: Vec<String> = argv.into_iter().filter(|a| SCHEMES.iter().any(|s| a.starts_with(&format!("{s}://")))).collect();
            later(app, move |app| for a in &links { handle_link(&app, a); });
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_notification::init())
        .setup(move |app| {
            mark("setup");
            let collector = if settled { reconcile(&here) } else { eprintln!("puddle: running from a temporary place; nothing is registered"); "off".to_string() };
            mark("reconcile");
            let approval = collector == "approval";
            let collector = collector == "enabled";
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Regular);
            watch_theme(app.handle());
            watch_menu_bar(app.handle());

            let me =MenuItem::with_id(app, "me", "Me", true, None::<&str>)?;
            let dash = MenuItem::with_id(app, "dash", "Team dashboard", true, None::<&str>)?;
            let open = MenuItem::with_id(app, "open", "Settings…", true, None::<&str>)?;
            let check = MenuItem::with_id(app, "check", "Check for updates…", true, None::<&str>)?;
            app.manage(CheckItem(check.clone()));
            let login = CheckMenuItem::with_id(app, "login", "Open at login", true, login_now(), None::<&str>)?;
            app.manage(LoginItem(login.clone()));
            if settled && old_login_items() { set_open_at_login(app.handle(), true); }
            let report = MenuItem::with_id(app, "report", "Report a problem…", true, None::<&str>)?;
            let remove = MenuItem::with_id(app, "remove", "Remove Puddle…", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit Puddle", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let menu = if DEV {
                let reset = MenuItem::with_id(app, "reset", "Reset onboarding (dev)", true, None::<&str>)?;
                Menu::with_items(app, &[&me, &dash, &sep, &open, &check, &login, &reset, &PredefinedMenuItem::separator(app)?, &report, &remove, &quit])?
            } else {
                Menu::with_items(app, &[&me, &dash, &sep, &open, &check, &login, &PredefinedMenuItem::separator(app)?, &report, &remove, &quit])?
            };
            if approval {
                let allow = MenuItem::with_id(app, "allow_bg", "Allow Puddle to keep counting in the background…", true, None::<&str>)?;
                menu.prepend(&allow)?;
            }
            let upd = MenuItem::with_id(app, "update", "Install update…", true, None::<&str>)?;
            app.manage(UpdateMenu { menu: menu.clone(), item: upd, shown: std::sync::Mutex::new(None) });

            TrayIconBuilder::with_id("puddle")
                .icon(tray_icon(mac_dark()))
                .icon_as_template(false)
                .title(if DEV { "DEV" } else { "" })
                .tooltip("Puddle")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| {
                    let id = e.id.as_ref().to_string();
                    later(app, move |app| match id.as_str() {
                        "me" => open_me(&app),
                        "dash" => open_dashboard(app.clone()),
                        "open" => open_settings(app.clone()),
                        "report" => open_view(&app, &format!("{ME}mac#report")),
                        "allow_bg" => { agent("settings"); }
                        "check" => check_now(&app),
                        "reset" => show_main(&app, "/?app&reset"),
                        "remove" => show_main(&app, "/?app&remove"),
                        "login" => { set_open_at_login(&app, !login_now()); }
                        "quit" => app.exit(0),
                        "update" => {
                            if let Some(st) = app.try_state::<UpdateMenu>() { let _ = st.item.set_text("Installing update…"); let _ = st.item.set_enabled(false); }
                            std::thread::spawn(|| { local("POST", "/api/update/install"); });
                        }
                        _ => {}
                    });
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, rect, .. } = e {
                        later(tray.app_handle(), move |app| toggle_popover(&app, rect));
                    }
                })
                .build(app)?;
            mark("menu");

            let child = if collector {
                let mut up = false;
                for i in 0..100 {
                    if let Some(st) = status() { if usable(&st, &here) { up = true; break; } if i == 40 { stop_helper(); } }
                    if i == 20 { kickstart(false); }
                    if i == 60 { eprintln!("puddle: the background collector isn't answering; registering it again"); agent("unregister"); agent("register"); }
                    std::thread::sleep(Duration::from_millis(250));
                }
                if up { None } else { eprintln!("puddle: the background collector didn't answer; running the helper here"); stop_helper(); ensure_services(app.handle()) }
            } else { ensure_services(app.handle()) };
            mark("collector");
            app.manage(Companion(std::sync::Mutex::new(child)));
            if settled {
                let h = app.handle().clone();
                let here = here.clone();
                std::thread::spawn(move || {
                    let mine = bundle_res().map(|r| built_of(&r)).unwrap_or(0);
                    let mut down = 0;
                    let mut retook = std::time::Instant::now() - Duration::from_secs(600);
                    let mut seen = None;
                    loop {
                        std::thread::sleep(Duration::from_secs(30));
                        if stopping() { return; }
                        let moved = where_now(&here);
                        let sure = moved != Moved::Stay && seen == Some(std::mem::discriminant(&moved));
                        seen = (moved != Moved::Stay).then(|| std::mem::discriminant(&moved));
                        match if sure { moved } else { Moved::Stay } {
                            Moved::Trashed => {
                                if let Some(b) = place::live_bundle() { detach(&b); }
                                agent("unregister");
                                on_main(&h, |a| set_open_at_login(a, false));
                                h.exit(0);
                                return;
                            }
                            Moved::Elsewhere(p) => { eprintln!("puddle: this copy moved; opening it from where it is now"); relaunch(&p); h.exit(0); return; }
                            Moved::Replaced => if let Some(r) = here.as_deref().and_then(installed_copy) { eprintln!("puddle: this copy was replaced; opening the new one"); relaunch(&r); h.exit(0); return; },
                            _ => {}
                        }
                        if !collector { continue; }
                        let owns = h.try_state::<Companion>().map(|s| s.0.lock().map(|g| g.is_some()).unwrap_or(false)).unwrap_or(false);
                        if owns { continue; }
                        let Some(st) = status() else { down += 1; if down >= 2 { kickstart(down % 4 == 0); } continue };
                        down = 0;
                        if !same_app(&st, &here) {
                            if !usable(&st, &here) && retook.elapsed() > Duration::from_secs(600) {
                                retook = std::time::Instant::now();
                                eprintln!("puddle: the helper running belongs to a copy of Puddle that isn't installed; taking over");
                                agent("unregister"); stop_helper(); agent("register"); kickstart(true);
                            }
                            continue;
                        }
                        let theirs = st["built"].as_u64().unwrap_or(0);
                        if theirs > mine && mine > 0 {
                            if let Some(app_path) = std::env::current_exe().ok().and_then(|e| e.parent()?.parent()?.parent().map(|p| p.to_path_buf())) {
                                let _ = std::process::Command::new("/bin/sh").arg("-c").arg(format!("sleep 1; /usr/bin/open -n \"{}\"", app_path.display().to_string().replace('"', "\\\""))).spawn();
                                h.exit(0);
                            }
                        } else if mine > theirs && theirs > 0 { kickstart(true); }
                    }
                });
            }
            {
                let h = app.handle().clone();
                std::thread::spawn(move || loop {
                    std::thread::sleep(Duration::from_secs(30));
                    if stopping() { return; }
                    let Some(state) = h.try_state::<Companion>() else { continue };
                    let exited = match state.0.lock() {
                        Ok(mut g) => match g.as_mut() { Some(c) => matches!(c.try_wait(), Ok(Some(_))), None => false },
                        Err(_) => false,
                    };
                    if !exited || local("GET", "/api/choices").is_some() { continue; }
                    eprintln!("puddle: the engine stopped; starting it again");
                    let fresh = ensure_services(&h);
                    if let Ok(mut g) = state.0.lock() { *g = fresh; };
                });
            }
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                let h = app.handle().clone();
                app.deep_link().on_open_url(move |event| {
                    let links: Vec<String> = event.urls().iter().map(|u| u.to_string()).collect();
                    later(&h, move |app| for u in &links { handle_link(&app, u); });
                });
                if let Ok(Some(urls)) = app.deep_link().get_current() {
                    for u in urls { handle_link(app.handle(), u.as_str()); }
                }
            }
            let handle = app.handle().clone();
            mark("tasks");
            popover(&handle);
            mark("popover");
            let fresh = local("GET", "/api/status")
                .and_then(|b| serde_json::from_str::<serde_json::Value>(&b).ok())
                .map_or(true, |v| v["needsSetup"].as_bool().unwrap_or(true) || v["translocated"].as_bool().unwrap_or(false));
            mark("status");
            if !settled {
                show_main(&handle, "/?app&move");
            } else if fresh {
                show_main(&handle, "/?app");
            } else {
                let updated = just_updated(&handle);
                if read_place().and_then(|v| v["open"].as_bool()).unwrap_or(!updated) { open_me(&handle); }
            }
            if std::env::var("PUDDLE_SELFTEST").as_deref() == Ok("team") {
                let h = handle.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_secs(3));
                    eprintln!("selftest: menu bar title = {:?}", local("GET", "/api/today").and_then(|b| serde_json::from_str::<serde_json::Value>(&b).ok()).and_then(|v| v["label"].as_str().map(str::to_string)));
                    let h2 = h.clone();
                    let _ = h.run_on_main_thread(move || open_dashboard(h2));
                    std::thread::sleep(Duration::from_secs(5));
                    let h3 = h.clone();
                    let _ = h.run_on_main_thread(move || {
                        eprintln!("selftest: team window at {:?}, visible = {:?}", h3.get_webview_window("view").and_then(|w| w.url().ok()).map(|u| u.path().to_string()), h3.get_webview_window("view").map(|w| w.is_visible()));
                    });
                });
            } else if let Some(t) = std::env::var("PUDDLE_SELFTEST").ok().filter(|t| ["remove", "remove-all", "move"].contains(&t.as_str())) {
                let h = handle.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_secs(4));
                    let page = if t == "move" { "/?app&move" } else { "/?app&remove" };
                    let h2 = h.clone();
                    let _ = h.run_on_main_thread(move || show_main(&h2, page));
                    std::thread::sleep(Duration::from_secs(3));
                    let click = if t == "remove-all" { "document.querySelector('#forget .pick').click(); document.querySelector('#next').click()" } else { "document.querySelector('#next').click()" };
                    let h3 = h.clone();
                    let _ = h.run_on_main_thread(move || { if let Some(w) = h3.get_webview_window("main") { let _ = w.eval(click); } });
                    eprintln!("selftest: pressed {t}");
                });
            } else if std::env::var("PUDDLE_SELFTEST").is_ok() {
                let h = handle.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_secs(5));
                    let h2 = h.clone();
                    let _ = h.run_on_main_thread(move || {
                        let w = main_window(&h2);
                        eprintln!("selftest: main visible before = {:?}", w.is_visible());
                        let _ = w.eval("location.href = '/__puddle/onboarding_done'");
                    });
                    std::thread::sleep(Duration::from_secs(3));
                    let h3 = h.clone();
                    let _ = h.run_on_main_thread(move || {
                        eprintln!("selftest: main visible after = {:?}, me visible = {:?}", h3.get_webview_window("main").map(|w| w.is_visible()), h3.get_webview_window("view").map(|w| w.is_visible()));
                    });
                });
            }
            let h_upd = handle.clone();
            std::thread::spawn(move || loop {
                std::thread::sleep(Duration::from_secs(20));
                check_update(&h_upd);
                std::thread::sleep(Duration::from_secs(10 * 60));
            });
            update_title(&handle);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Puddle")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                if !["view", "main"].iter().any(|l| app.get_webview_window(l).and_then(|w| w.is_visible().ok()).unwrap_or(false)) { open_me(app); }
            }
            if let tauri::RunEvent::Exit = event {
                if let Some(c) = app.try_state::<Companion>() {
                    if let Some(mut child) = c.0.lock().ok().and_then(|mut g| g.take()) { local("POST", "/api/bye"); let _ = child.kill(); }
                }
            }
        });
}
