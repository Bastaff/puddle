use std::path::{Path, PathBuf};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind { Permanent, Temporary, Trash, Gone }

pub fn kind_of(bundle: &Path, home: &Path, tmp: &Path, exists: impl Fn(&Path) -> bool, writable: impl Fn(&Path) -> bool) -> Kind {
    let s = bundle.to_string_lossy();
    if s.contains("/.Trash/") { return Kind::Trash; }
    if !exists(bundle) { return Kind::Gone; }
    if s.contains("/AppTranslocation/") { return Kind::Temporary; }
    if bundle.starts_with("/Volumes") && !bundle.parent().is_some_and(&writable) { return Kind::Temporary; }
    let temp = [home.join("Downloads"), tmp.to_path_buf(), "/private/var/folders".into(), "/var/folders".into(), "/private/tmp".into(), "/tmp".into()];
    if temp.iter().any(|d| !d.as_os_str().is_empty() && bundle.starts_with(d)) { return Kind::Temporary; }
    Kind::Permanent
}

pub fn writable(p: &Path) -> bool {
    use std::os::unix::ffi::OsStrExt;
    let Ok(c) = std::ffi::CString::new(p.as_os_str().as_bytes()) else { return false };
    unsafe { libc::access(c.as_ptr(), libc::W_OK) == 0 }
}

pub fn kind(bundle: &Path) -> Kind {
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    let tmp = std::env::var_os("TMPDIR").map(PathBuf::from).unwrap_or_default();
    kind_of(bundle, &home, &tmp, |p| p.exists(), writable)
}

pub fn bundle_of(exe: &Path) -> Option<PathBuf> {
    let b = exe.parent()?.parent()?.parent()?;
    (b.extension()? == "app").then(|| b.to_path_buf())
}

fn exe_of(pid: i32) -> Option<PathBuf> {
    let mut buf = vec![0u8; libc::PROC_PIDPATHINFO_MAXSIZE as usize];
    let n = unsafe { libc::proc_pidpath(pid, buf.as_mut_ptr() as *mut libc::c_void, buf.len() as u32) };
    (n > 0).then(|| PathBuf::from(String::from_utf8_lossy(&buf[..n as usize]).to_string()))
}

pub fn live_bundle() -> Option<PathBuf> {
    let exe = exe_of(unsafe { libc::getpid() }).or_else(|| std::env::current_exe().ok())?;
    let b = bundle_of(&exe)?;
    Some(std::fs::canonicalize(&b).unwrap_or(b))
}

pub fn is_helper(pid: i32) -> bool {
    exe_of(pid).is_some_and(|p| p.ends_with("Contents/MacOS/node") && bundle_of(&p).is_some())
}

pub fn is_ours(bundle: &Path, id: &str) -> bool {
    bundle.join("Contents/MacOS/joule").exists()
        && std::fs::read_to_string(bundle.join("Contents/Info.plist")).is_ok_and(|s| s.contains(&format!("<string>{id}</string>")))
}

pub fn replacement(start: &Path, live: Option<&Path>, home: &Path, id: &str) -> Option<PathBuf> {
    let name = start.file_name()?;
    [start.to_path_buf(), Path::new("/Applications").join(name), home.join("Applications").join(name)]
        .into_iter().find(|c| Some(c.as_path()) != live && is_ours(c, id))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn k(p: &str) -> Kind {
        kind_of(Path::new(p), Path::new("/Users/x"), Path::new("/private/var/folders/ab/T"), |p| !p.to_string_lossy().contains("gone"), |p| !p.starts_with("/Volumes/Puddle"))
    }
    #[test]
    fn places() {
        assert_eq!(k("/Applications/Puddle.app"), Kind::Permanent);
        assert_eq!(k("/Users/x/Applications/Puddle.app"), Kind::Permanent);
        assert_eq!(k("/Users/x/Tools/Puddle.app"), Kind::Permanent);
        assert_eq!(k("/Users/x/Downloads/Puddle.app"), Kind::Temporary);
        assert_eq!(k("/Users/x/Downloads/Puddle 2/Puddle.app"), Kind::Temporary);
        assert_eq!(k("/Users/x/DownloadsOld/Puddle.app"), Kind::Permanent);
        assert_eq!(k("/private/var/folders/zz/d/AppTranslocation/1234/d/Puddle.app"), Kind::Temporary);
        assert_eq!(k("/private/var/folders/ab/T/puddle-update/old.app"), Kind::Temporary);
        assert_eq!(k("/Volumes/Puddle/Puddle.app"), Kind::Temporary);
        assert_eq!(k("/Volumes/Work/Apps/Puddle.app"), Kind::Permanent);
        assert_eq!(k("/Users/x/.Trash/Puddle.app"), Kind::Trash);
        assert_eq!(k("/Applications/gone/Puddle.app"), Kind::Gone);
    }
    #[test]
    fn bundles() {
        assert_eq!(bundle_of(Path::new("/Applications/Puddle Dev.app/Contents/MacOS/joule")), Some(PathBuf::from("/Applications/Puddle Dev.app")));
        assert_eq!(bundle_of(Path::new("/usr/local/bin/node")), None);
    }
    #[test]
    fn replacements() {
        let d = std::env::temp_dir().join(format!("puddle-place-{}", std::process::id()));
        let a = d.join("A/PuddlePlaceTest.app");
        std::fs::create_dir_all(a.join("Contents/MacOS")).unwrap();
        std::fs::write(a.join("Contents/MacOS/joule"), "").unwrap();
        std::fs::write(a.join("Contents/Info.plist"), "<key>CFBundleIdentifier</key><string>rip.puddle.mac</string>").unwrap();
        assert_eq!(replacement(&a, Some(Path::new("/x/.Trash/Puddle.app")), &d, "rip.puddle.mac"), Some(a.clone()));
        assert_eq!(replacement(&a, Some(&a), &d, "rip.puddle.mac"), None);
        assert_eq!(replacement(&a, None, &d, "rip.puddle.mac.dev"), None);
        std::fs::remove_dir_all(&d).unwrap();
    }
}
