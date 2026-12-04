import Foundation
import Security
import DeviceCheck
import ServiceManagement

private let tag = "rip.puddle.mac.device".data(using: .utf8)!

private func out(_ obj: [String: Any]) -> UnsafeMutablePointer<CChar> {
    let data = (try? JSONSerialization.data(withJSONObject: obj)) ?? Data("{}".utf8)
    return strdup(String(decoding: data, as: UTF8.self))!
}

private func query(_ group: String) -> [CFString: Any] {
    [kSecClass: kSecClassKey, kSecAttrApplicationTag: tag, kSecAttrKeyClass: kSecAttrKeyClassPrivate,
     kSecUseDataProtectionKeychain: true, kSecAttrAccessGroup: group]
}

private func load(_ group: String) -> SecKey? {
    var item: CFTypeRef?
    var q = query(group); q[kSecReturnRef] = true
    guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let k = item else { return nil }
    return (k as! SecKey)
}

private func create(_ group: String, enclave: Bool) -> (SecKey?, String?) {
    var err: Unmanaged<CFError>?
    guard let acl = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly, enclave ? .privateKeyUsage : [], &err) else {
        return (nil, "access control: \(err!.takeRetainedValue())")
    }
    var attrs: [CFString: Any] = [kSecAttrKeyType: kSecAttrKeyTypeECSECPrimeRandom, kSecAttrKeySizeInBits: 256,
        kSecPrivateKeyAttrs: [kSecAttrIsPermanent: true, kSecAttrApplicationTag: tag, kSecAttrAccessControl: acl,
                              kSecAttrAccessGroup: group, kSecUseDataProtectionKeychain: true] as [CFString: Any]]
    if enclave { attrs[kSecAttrTokenID] = kSecAttrTokenIDSecureEnclave }
    guard let k = SecKeyCreateRandomKey(attrs as CFDictionary, &err) else { return (nil, "\(err!.takeRetainedValue())") }
    return (k, nil)
}

private func tier(_ k: SecKey) -> String {
    let a = SecKeyCopyAttributes(k) as? [CFString: Any]
    return (a?[kSecAttrTokenID] as? String) == (kSecAttrTokenIDSecureEnclave as String) ? "enclave" : "software"
}

@_cdecl("puddle_device")
public func puddle_device(_ g: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar> {
    let group = String(cString: g)
    var key = load(group), problem: String? = nil
    if key == nil { (key, problem) = create(group, enclave: true) }
    if key == nil { let (k, p) = create(group, enclave: false); key = k; problem = p ?? problem }
    guard let k = key, let pub = SecKeyCopyPublicKey(k), let raw = SecKeyCopyExternalRepresentation(pub, nil) as Data? else {
        return out(["tier": "none", "error": problem ?? "no key"])
    }
    return out(["tier": tier(k), "pub": raw.base64EncodedString()])
}

@_cdecl("puddle_sign")
public func puddle_sign(_ g: UnsafePointer<CChar>, _ msg: UnsafePointer<UInt8>, _ len: Int) -> UnsafeMutablePointer<CChar> {
    guard let k = load(String(cString: g)) else { return out(["error": "no key"]) }
    var err: Unmanaged<CFError>?
    guard let sig = SecKeyCreateSignature(k, .ecdsaSignatureMessageX962SHA256, Data(bytes: msg, count: len) as CFData, &err) as Data? else {
        return out(["error": "\(err!.takeRetainedValue())"])
    }
    return out(["sig": sig.base64EncodedString()])
}

@_cdecl("puddle_attest")
public func puddle_attest(_ hash: UnsafePointer<UInt8>, _ len: Int) -> UnsafeMutablePointer<CChar> {
    let svc = DCAppAttestService.shared
    guard svc.isSupported else { return out(["error": "unsupported"]) }
    let client = Data(bytes: hash, count: len), done = DispatchSemaphore(value: 0)
    var result: [String: Any] = ["error": "timeout"]
    svc.generateKey { id, e in
        guard let id = id else { result = ["error": "generateKey: \(e.map { "\($0)" } ?? "nil")"]; done.signal(); return }
        svc.attestKey(id, clientDataHash: client) { att, e in
            if let a = att { result = ["keyId": id, "attestation": a.base64EncodedString()] } else { result = ["error": "attestKey: \(e.map { "\($0)" } ?? "nil")"] }
            done.signal()
        }
    }
    _ = done.wait(timeout: .now() + 60)
    return out(result)
}

@_cdecl("puddle_free")
public func puddle_free(_ p: UnsafeMutablePointer<CChar>) { free(p) }

@_cdecl("puddle_agent")
public func puddle_agent(_ op: UnsafePointer<CChar>, _ plist: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar> {
    guard #available(macOS 13.0, *) else { return out(["status": "unsupported"]) }
    let svc = SMAppService.agent(plistName: String(cString: plist))
    let name: (SMAppService.Status) -> String = { s in
        switch s { case .enabled: return "enabled"; case .requiresApproval: return "approval"; case .notRegistered: return "off"; case .notFound: return "missing"; @unknown default: return "unknown" }
    }
    var problem: String? = nil
    switch String(cString: op) {
    case "register": do { try svc.register() } catch { problem = "\(error)" }
    case "unregister": do { try svc.unregister() } catch { problem = "\(error)" }
    case "settings": SMAppService.openSystemSettingsLoginItems()
    default: break
    }
    var r: [String: Any] = ["status": name(svc.status)]
    if let e = problem { r["error"] = e }
    return out(r)
}

@_cdecl("puddle_login")
public func puddle_login(_ op: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar> {
    guard #available(macOS 13.0, *) else { return out(["status": "unsupported"]) }
    let svc = SMAppService.mainApp
    var problem: String? = nil
    switch String(cString: op) {
    case "register": if svc.status != .enabled { do { try svc.register() } catch { problem = "\(error)" } }
    case "unregister": if svc.status != .notRegistered { do { try svc.unregister() } catch { problem = "\(error)" } }
    default: break
    }
    let s: String
    switch svc.status { case .enabled: s = "enabled"; case .requiresApproval: s = "approval"; case .notRegistered: s = "off"; case .notFound: s = "missing"; @unknown default: s = "unknown" }
    var r: [String: Any] = ["status": s]
    if let e = problem { r["error"] = e }
    return out(r)
}

@_cdecl("puddle_forget")
public func puddle_forget(_ g: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar> {
    let s = SecItemDelete(query(String(cString: g)) as CFDictionary)
    return out(s == errSecSuccess || s == errSecItemNotFound ? ["ok": true] : ["ok": false, "error": "\(s)"])
}

@_cdecl("puddle_trash")
public func puddle_trash(_ p: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar> {
    let url = URL(fileURLWithPath: String(cString: p))
    guard FileManager.default.fileExists(atPath: url.path) else { return out(["ok": true]) }
    do { var to: NSURL?; try FileManager.default.trashItem(at: url, resultingItemURL: &to); return out(["ok": true, "to": to?.path ?? ""]) }
    catch { return out(["ok": false, "error": "\(error)"]) }
}

@_cdecl("puddle_original")
public func puddle_original(_ p: UnsafePointer<CChar>) -> UnsafeMutablePointer<CChar> {
    let path = String(cString: p)
    typealias IsT = @convention(c) (CFURL, UnsafeMutablePointer<DarwinBoolean>, UnsafeMutablePointer<Unmanaged<CFError>?>?) -> DarwinBoolean
    typealias Orig = @convention(c) (CFURL, UnsafeMutablePointer<Unmanaged<CFError>?>?) -> Unmanaged<CFURL>?
    guard let h = dlopen("/System/Library/Frameworks/Security.framework/Security", RTLD_LAZY),
          let a = dlsym(h, "SecTranslocateIsTranslocatedURL"), let b = dlsym(h, "SecTranslocateCreateOriginalPathForURL") else { return out(["path": path]) }
    let url = URL(fileURLWithPath: path) as CFURL
    var moved: DarwinBoolean = false
    guard unsafeBitCast(a, to: IsT.self)(url, &moved, nil).boolValue, moved.boolValue,
          let o = unsafeBitCast(b, to: Orig.self)(url, nil)?.takeRetainedValue() else { return out(["path": path]) }
    return out(["path": (o as URL).path, "translocated": true])
}
