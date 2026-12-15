#if ORCA_CUSTOM
import AppKit
import Darwin
import Foundation
import OrcaComputerUseMacOSCore
import Security

private func controlSocket(_ path: String, listenForApp: Bool) throws -> Int32 {
    var address = sockaddr_un()
    address.sun_family = sa_family_t(AF_UNIX)
    let size = MemoryLayout.size(ofValue: address.sun_path)
    guard path.utf8.count < size else { throw CustomHelperError.unsafePath }
    _ = withUnsafeMutableBytes(of: &address.sun_path) { bytes in
        path.withCString { strlcpy(bytes.baseAddress!.assumingMemoryBound(to: CChar.self), $0, size) }
    }
    let fd = socket(AF_UNIX, SOCK_STREAM, 0)
    guard fd >= 0 else { throw CustomHelperError.launchFailed }
    let result = withUnsafePointer(to: &address) {
        $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
            let length = socklen_t(MemoryLayout<sockaddr_un>.size)
            return listenForApp ? bind(fd, $0, length) : connect(fd, $0, length)
        }
    }
    guard result == 0 else { throw CustomHelperError.launchFailed }
    return fd
}

func signedPeer(_ fd: Int32, identifier: String, hash: Data? = nil) -> Bool {
    guard var token = peerAuditToken(fd), let requirement = try? CustomHelperBundle.requirement(identifier, hash: hash)
    else { return false }
    let data = Data(bytes: &token, count: MemoryLayout<audit_token_t>.size)
    var code: SecCode?
    return SecCodeCopyGuestWithAttributes(nil, [kSecGuestAttributeAudit: data] as CFDictionary, [], &code) == errSecSuccess
        && code.map { SecCodeCheckValidity($0, [], requirement) == errSecSuccess } == true
}

// NSWorkspace returns a process identity, unlike the short-lived /usr/bin/open wrapper.
@MainActor
final class CustomHelperLaunch {
    private var app: NSRunningApplication?
    private var ready = false
    private let path = "/private/tmp/orca-cu-\(UUID().uuidString).sock"
    // Releasing a suspended source traps if launch validation throws before resume().
    private lazy var termination = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
    private lazy var parent = DispatchSource.makeProcessSource(identifier: getppid(), eventMask: .exit, queue: .main)

    private func stop(_ code: Int32) -> Never {
        if !ready { unlink(path) }
        if let app, !app.isTerminated { app.forceTerminate() }
        exit(code)
    }

    func run(target: URL, args: [String]) throws -> Never {
        guard getppid() > 1, let mode = args.first,
              ["--agent", "--permission-status", "--permission", "--permissions"].contains(mode)
        else { throw CustomHelperError.launchFailed }
        alarm(10)
        let (lock, hash) = try CustomHelperBundle.prepare(target)
        alarm(0)
        signal(SIGTERM, SIG_IGN)
        signal(SIGPIPE, SIG_IGN)
        termination.setEventHandler { self.stop(1) }
        termination.resume()
        parent.setEventHandler { self.stop(1) }
        parent.resume()
        guard getppid() > 1 else { exit(1) }
        umask(0o077)
        let server = try controlSocket(path, listenForApp: true)
        guard listen(server, 1) == 0 else { stop(1) }
        let probe = mode == "--permission-status"
        DispatchQueue.main.asyncAfter(deadline: .now() + 9) {
            if probe || !self.ready { self.stop(1) }
        }
        let config = NSWorkspace.OpenConfiguration()
        config.createsNewApplicationInstance = true
        config.allowsRunningApplicationSubstitution = false
        config.promptsUserIfNeeded = false
        config.addsToRecentItems = false
        config.activates = false
        config.hides = probe || mode == "--agent"
        config.arguments = args + ["--supervisor", path]
        Task {
            guard let app = try? await NSWorkspace.shared.openApplication(at: target, configuration: config),
                  app.bundleIdentifier == CustomHelperBundle.id,
                  app.executableURL?.path == target.appendingPathComponent(CustomHelperBundle.executable).path
            else { self.stop(1) }
            self.app = app
            let pid = app.processIdentifier
            DispatchQueue.global().async {
                let fd = accept(server, nil, nil)
                guard fd >= 0, peerProcessId(fd) == pid,
                      signedPeer(fd, identifier: CustomHelperBundle.id, hash: hash) else {
                    DispatchQueue.main.async { self.stop(1) }
                    return
                }
                close(server)
                close(lock)
                DispatchQueue.main.async {
                    unlink(self.path)
                    self.ready = true
                    guard writeAll(Data([1]), to: fd) else { self.stop(1) }
                    if !probe && mode != "--agent" {
                        _ = writeAll(Data([1]), to: STDOUT_FILENO)
                    }
                }
                let result = readLine(from: fd)
                DispatchQueue.main.async {
                    if probe, let result { print(result) }
                    self.stop(probe && result == nil ? 1 : 0)
                }
            }
        }
        RunLoop.main.run()
        stop(1)
    }
}

// Keep the owner socket open until exit. Even SIGKILL of the launcher tears down a wedged agent.
final class CustomHelperOwner {
    let fd: Int32
    private let monitor: AuthenticatedConnectionHangupMonitor

    @MainActor
    init(path: String) throws {
        guard getppid() == 1, Bundle.main.bundleURL.lastPathComponent == CustomHelperBundle.name + ".app"
        else { throw CustomHelperError.unsafePath }
        alarm(10)
        _ = NSApplication.shared
        fd = try controlSocket(path, listenForApp: false)
        var byte: UInt8 = 0
        guard signedPeer(fd, identifier: CustomHelperBundle.id), read(fd, &byte, 1) == 1, byte == 1
        else { throw CustomHelperError.launchFailed }
        monitor = try AuthenticatedConnectionHangupMonitor(fileDescriptor: fd, onHangup: { _exit(1) })
        monitor.start()
        alarm(0)
    }
}
#endif
