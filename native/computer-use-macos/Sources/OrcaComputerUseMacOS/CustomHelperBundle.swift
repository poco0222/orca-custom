#if ORCA_CUSTOM
import Darwin
import Foundation
import Security

enum CustomHelperError: Error {
    case unsafePath, invalidSignature, launchFailed
}

enum CustomHelperBundle {
    static let name = "Orca Custom Computer Use"
    static let id = "com.orca-custom.app.computer-use"
    static let leaf = "1A64886FC7E5E1F662DC5067290692D01303F009"
    static let executable = "Contents/MacOS/orca-computer-use-macos"

    static func requirement(_ id: String, hash: Data? = nil) throws -> SecRequirement {
        var text = "identifier \"\(id)\" and certificate leaf = H\"\(leaf)\""
        if let hash {
            let hex = hash.map { String(format: "%02x", $0) }.joined()
            text += " and cdhash H\"\(hex)\""
        }
        var requirement: SecRequirement?
        guard SecRequirementCreateWithString(text as CFString, [], &requirement) == errSecSuccess,
              let requirement else { throw CustomHelperError.invalidSignature }
        return requirement
    }

    private static func hash(_ url: URL) throws -> Data {
        var code: SecStaticCode?
        var info: CFDictionary?
        let flags = SecCSFlags(rawValue: kSecCSStrictValidate | kSecCSCheckAllArchitectures)
        guard SecStaticCodeCreateWithPath(url as CFURL, [], &code) == errSecSuccess, let code,
              SecStaticCodeCheckValidity(code, flags, try requirement(id)) == errSecSuccess,
              SecCodeCopySigningInformation(code, [], &info) == errSecSuccess,
              let dict = info as? [String: Any],
              let hash = dict[kSecCodeInfoUnique as String] as? Data,
              let plist = dict[kSecCodeInfoPList as String] as? [String: Any],
              plist["CFBundleIdentifier"] as? String == id,
              plist["CFBundleDisplayName"] as? String == name,
              plist["CFBundleExecutable"] as? String == "orca-computer-use-macos"
        else { throw CustomHelperError.invalidSignature }
        return hash
    }

    // Bound cleanup to the four files produced by build-computer-macos, even after a crashed copy.
    private static let files: Set<String> = [
        executable, "Contents/Info.plist", "Contents/Resources/AppIcon.icns", "Contents/_CodeSignature/CodeResources"
    ]
    private static let directories: Set<String> = ["", "Contents", "Contents/MacOS", "Contents/Resources", "Contents/_CodeSignature"]

    static func checkTree(_ url: URL, _ relative: String = "") throws {
        var item = stat()
        guard lstat(url.path, &item) == 0, item.st_uid == getuid(), item.st_mode & 0o022 == 0
        else { throw CustomHelperError.unsafePath }
        if directories.contains(relative), item.st_mode & S_IFMT == S_IFDIR {
            for child in try FileManager.default.contentsOfDirectory(atPath: url.path) {
                try checkTree(url.appendingPathComponent(child), relative.isEmpty ? child : relative + "/" + child)
            }
        } else if !files.contains(relative) || item.st_mode & S_IFMT != S_IFREG || item.st_nlink != 1 {
            throw CustomHelperError.unsafePath
        }
    }

    // The lock covers publication and LaunchServices check-in, not the lifetime of an agent.
    static func prepare(_ target: URL) throws -> (lock: Int32, hash: Data) {
        let source = Bundle.main.bundleURL
        let root = target.deletingLastPathComponent()
        let support = root.deletingLastPathComponent()
        guard let home = ProcessInfo.processInfo.environment["HOME"], home.hasPrefix("/"),
              support.path == home + "/Library/Application Support",
              support.resolvingSymlinksInPath().path == support.path,
              root.lastPathComponent == name + ".noindex", target.lastPathComponent == name + ".app",
              source.lastPathComponent == "Orca Computer Use.app",
              source.resolvingSymlinksInPath().path == source.path
        else { throw CustomHelperError.unsafePath }
        try checkTree(source)
        let expected = try hash(source)
        if mkdir(root.path, 0o700) != 0 && errno != EEXIST { throw CustomHelperError.unsafePath }
        let fd = open(root.path, O_DIRECTORY | O_NOFOLLOW_ANY | O_RDONLY | O_CLOEXEC)
        var item = stat()
        guard fd >= 0, fstat(fd, &item) == 0, item.st_uid == getuid(), item.st_mode & 0o777 == 0o700,
              flock(fd, LOCK_EX) == 0 else { throw CustomHelperError.unsafePath }
        let manager = FileManager.default
        let staging = root.appendingPathComponent(".incoming.app")
        if lstat(staging.path, &item) == 0 {
            try checkTree(staging)
            try manager.removeItem(at: staging)
        }
        let exists = lstat(target.path, &item) == 0
        if exists {
            try checkTree(target)
            if try hash(target) == expected { return (fd, expected) }
        }
        try manager.copyItem(at: source, to: staging)
        try checkTree(staging)
        guard try hash(staging) == expected,
              renamex_np(staging.path, target.path, exists ? UInt32(RENAME_SWAP) : UInt32(RENAME_EXCL)) == 0
        else { throw CustomHelperError.invalidSignature }
        if exists { try manager.removeItem(at: staging) }
        return (fd, expected)
    }
}
#endif
