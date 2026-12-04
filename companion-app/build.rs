use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

const SOURCES: [(&str, &str); 4] = [("../companion", "companion"), ("../collector", "collector"), ("../plugin", "plugin"), ("../package.json", "package.json")];

fn files(dir: &Path, rel: &str, out: &mut Vec<(String, PathBuf)>) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if name.starts_with('.') { continue; }
        let p = e.path();
        let r = format!("{rel}/{name}");
        if p.is_dir() { files(&p, &r, out); } else { out.push((r, p)); }
    }
}

fn main() {
    let mut list = Vec::new();
    for (src, rel) in SOURCES {
        println!("cargo:rerun-if-changed={src}");
        let p = Path::new(src);
        if p.is_dir() { files(p, rel, &mut list); } else if p.exists() { list.push((rel.to_string(), p.to_path_buf())); }
    }
    list.sort();
    let mut code = String::from("pub const SEAL: &[(&str, &str)] = &[\n");
    for (rel, p) in &list {
        let h = Sha256::digest(std::fs::read(p).unwrap_or_default());
        code.push_str(&format!("    ({rel:?}, \"{h:x}\"),\n"));
    }
    code.push_str("];\n");
    let out = PathBuf::from(std::env::var("OUT_DIR").unwrap()).join("seal.rs");
    std::fs::write(out, code).unwrap();
    swift();
    tauri_build::build()
}

fn swift() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("macos") { return; }
    println!("cargo:rerun-if-changed=swift/device.swift");
    let out = PathBuf::from(std::env::var("OUT_DIR").unwrap());
    let arch = if std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() == Ok("x86_64") { "x86_64" } else { "arm64" };
    let run = |cmd: &mut std::process::Command| -> String {
        let o = cmd.output().expect("run");
        if !o.status.success() { panic!("{:?}: {}", cmd, String::from_utf8_lossy(&o.stderr)); }
        String::from_utf8_lossy(&o.stdout).trim().to_string()
    };
    run(std::process::Command::new("xcrun").args(["swiftc", "-emit-library", "-static", "-O", "-module-name", "PuddleDevice", "-target", &format!("{arch}-apple-macos12.0"),
        "swift/device.swift", "-o"]).arg(out.join("libpuddledevice.a")));
    let sdk = run(std::process::Command::new("xcrun").args(["--sdk", "macosx", "--show-sdk-path"]));
    let swiftc = run(std::process::Command::new("xcrun").args(["--find", "swiftc"]));
    let toolchain = Path::new(&swiftc).parent().unwrap().parent().unwrap().join("lib/swift/macosx");
    println!("cargo:rustc-link-search=native={}", out.display());
    println!("cargo:rustc-link-search=native={sdk}/usr/lib/swift");
    println!("cargo:rustc-link-search=native={}", toolchain.display());
    println!("cargo:rustc-link-lib=static=puddledevice");
    for f in ["Foundation", "Security", "DeviceCheck", "ServiceManagement"] { println!("cargo:rustc-link-lib=framework={f}"); }
    println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");
}
