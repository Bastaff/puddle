use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::ffi::{CStr, CString};
use std::io::{BufRead, BufReader, Write};
use std::os::raw::c_char;
use std::sync::{Arc, Mutex};

extern "C" {
    fn puddle_device(group: *const c_char) -> *mut c_char;
    fn puddle_sign(group: *const c_char, msg: *const u8, len: usize) -> *mut c_char;
    fn puddle_attest(hash: *const u8, len: usize) -> *mut c_char;
    fn puddle_free(p: *mut c_char);
    fn puddle_agent(op: *const c_char, plist: *const c_char) -> *mut c_char;
    fn puddle_login(op: *const c_char) -> *mut c_char;
    fn puddle_forget(group: *const c_char) -> *mut c_char;
    fn puddle_trash(path: *const c_char) -> *mut c_char;
    fn puddle_original(path: *const c_char) -> *mut c_char;
}

fn take(p: *mut c_char) -> Value {
    if p.is_null() { return json!({"error": "null"}); }
    let v = unsafe { CStr::from_ptr(p) }.to_string_lossy().to_string();
    unsafe { puddle_free(p) };
    serde_json::from_str(&v).unwrap_or(json!({"error": "bad json"}))
}

pub fn agent(op: &str, plist: &str) -> Value {
    let (o, p) = (CString::new(op).unwrap(), CString::new(plist).unwrap());
    take(unsafe { puddle_agent(o.as_ptr(), p.as_ptr()) })
}

pub fn login(op: &str) -> Value { let o = CString::new(op).unwrap(); take(unsafe { puddle_login(o.as_ptr()) }) }
pub fn forget(group: &str) -> Value { let g = CString::new(group).unwrap(); take(unsafe { puddle_forget(g.as_ptr()) }) }
pub fn trash(path: &str) -> Value { let Ok(p) = CString::new(path) else { return json!({"ok": false}) }; take(unsafe { puddle_trash(p.as_ptr()) }) }
pub fn original(path: &str) -> String {
    let Ok(p) = CString::new(path) else { return path.to_string() };
    take(unsafe { puddle_original(p.as_ptr()) })["path"].as_str().unwrap_or(path).to_string()
}

pub const MARK: &str = "\u{1}puddle ";

pub struct Signer {
    group: CString,
    seal: Mutex<String>,
    key: Mutex<Option<(String, Vec<u8>, String)>>,
    counter: Mutex<u64>,
    file: Option<std::path::PathBuf>,
    written: Mutex<std::collections::VecDeque<(u64, usize, [u8; 32])>>,
    log_file: Option<std::path::PathBuf>,
}

impl Signer {
    pub fn new(group: &str, seal: String, dir: Option<std::path::PathBuf>) -> Arc<Signer> {
        let log_file = dir.as_ref().map(|d| d.join("companion.log"));
        let file = dir.map(|d| d.join("sign.json"));
        let n = file.as_ref().and_then(|f| std::fs::read_to_string(f).ok())
            .and_then(|s| serde_json::from_str::<Value>(&s).ok()).and_then(|v| v["n"].as_u64()).unwrap_or(0);
        Arc::new(Signer { group: CString::new(group).unwrap(), seal: Mutex::new(seal), key: Mutex::new(None), counter: Mutex::new(n), file, written: Mutex::new(Default::default()), log_file })
    }

    pub fn set_seal(&self, s: String) { *self.seal.lock().unwrap() = s; }

    fn device(&self) -> Option<(String, Vec<u8>, String)> {
        let mut k = self.key.lock().unwrap();
        if k.is_none() {
            let v = take(unsafe { puddle_device(self.group.as_ptr()) });
            if let (Some(p), Some(t)) = (v["pub"].as_str(), v["tier"].as_str()) {
                if let Ok(raw) = B64.decode(p) {
                    let id = format!("{:x}", Sha256::digest(&raw))[..32].to_string();
                    *k = Some((id, raw, t.to_string()));
                }
            } else if let Some(e) = v["error"].as_str() { eprintln!("puddle: device key: {e}"); }
        }
        k.clone()
    }

    fn handle(&self, req: &Value) -> Value {
        let seal = self.seal.lock().unwrap().clone();
        match req["op"].as_str().unwrap_or("") {
            "device" => match self.device() {
                Some((id, raw, tier)) => json!({"key": id, "pub": B64.encode(raw), "tier": tier, "seal": seal}),
                None => json!({"tier": "none", "seal": seal}),
            },
            "sign" => {
                let Some((id, _, _)) = self.device() else { return json!({"header": Value::Null}) };
                let n = { let mut c = self.counter.lock().unwrap(); *c += 1; if let Some(f) = &self.file { let _ = std::fs::write(f, json!({"n": *c}).to_string()); } *c };
                let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
                let clean = |k: &str| req[k].as_str().unwrap_or("").chars().filter(|c| c.is_ascii_graphic()).take(200).collect::<String>();
                let (m, p, h, nonce) = (clean("m"), clean("p"), clean("h"), clean("nonce"));
                let msg = format!("puddle-sig-v1\n{m}\n{p}\n{h}\n{n}\n{t}\n{nonce}\n{seal}\n{id}");
                let v = take(unsafe { puddle_sign(self.group.as_ptr(), msg.as_ptr(), msg.len()) });
                match v["sig"].as_str() {
                    Some(sig) => json!({"header": format!("v1 key={id} n={n} t={t} nonce={nonce} seal={seal} sig={sig}")}),
                    None => json!({"header": Value::Null}),
                }
            }
            "attest" => {
                let Some((_, raw, _)) = self.device() else { return json!({"error": "no key"}) };
                let Ok(challenge) = B64.decode(req["c"].as_str().unwrap_or("")) else { return json!({"error": "bad challenge"}) };
                let mut h = Sha256::new(); h.update(&challenge); h.update(&raw);
                let hash = h.finalize();
                take(unsafe { puddle_attest(hash.as_ptr(), hash.len()) })
            }
            "log" => json!({"log": self.log_check()}),
            _ => json!({"error": "unknown op"}),
        }
    }

    fn wrote(&self, end: u64, line: &str) {
        let mut w = self.written.lock().unwrap();
        w.push_back((end, line.len() + 1, Sha256::digest(line.as_bytes()).into()));
        while w.len() > 300 { w.pop_front(); }
    }

    fn log_check(&self) -> String {
        let w = self.written.lock().unwrap().clone();
        if w.is_empty() { return "empty".into(); }
        let Some(f) = &self.log_file else { return "none".into() };
        let Ok(text) = std::fs::read(f) else { return "missing".into() };
        let mut changed = 0;
        for (end, len, hash) in &w {
            let (end, len) = (*end as usize, *len);
            if end > text.len() || end < len { return "short".into(); }
            if <[u8; 32]>::from(Sha256::digest(&text[end - len..end - 1])) != *hash { changed += 1; }
        }
        if changed == 0 { "intact".into() } else { format!("edited:{changed}") }
    }

    pub fn serve(self: &Arc<Self>, out: std::process::ChildStdout, input: std::process::ChildStdin, mut log: Option<std::fs::File>) {
        let me = self.clone();
        let input = Arc::new(Mutex::new(input));
        std::thread::spawn(move || {
            for line in BufReader::new(out).lines() {
                let Ok(line) = line else { break };
                let Some(rest) = line.strip_prefix(MARK) else {
                    if let Some(f) = log.as_mut() { if writeln!(f, "{line}").is_ok() { if let Ok(end) = std::io::Seek::stream_position(f) { me.wrote(end, &line); } } }
                    continue;
                };
                let Ok(req) = serde_json::from_str::<Value>(rest) else { continue };
                let (me, input) = (me.clone(), input.clone());
                std::thread::spawn(move || {
                    let mut res = me.handle(&req);
                    res["id"] = req["id"].clone();
                    if let Ok(mut w) = input.lock() { let _ = writeln!(w, "{res}"); }
                });
            }
        });
    }
}
