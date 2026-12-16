"""Detached Orca Custom installer. Only the fixed current bundle may own a trial."""
from collections import Counter
import base64
import zlib
import zipfile
import unicodedata
import calendar
import contextlib
import ctypes
import fcntl
import errno
import hashlib
import json
import os
import plistlib
import pwd
import re
import select
import shutil
import socket
import sqlite3
import stat
import struct
import subprocess
import sys
import tempfile
import time
import uuid
from pathlib import Path

APP = "Orca Custom.app"
EXE = "Contents/MacOS/Orca Custom"
CLI = "Contents/Resources/bin/orca"
MANAGED = "orca-custom-install-v1"
MIGRATION = 'orca-custom-r1-eight-v1'
LEAF = "1a64886fc7e5e1f662dc5067290692d01303f009"
# update-v7-wal/release.json pins the pre-installer recovery copy and the full 310-r1 bundle.
PRE_INSTALL = "c445f7896c39acf1a89611ce1f843844e3b5fb952225b114fb5ab24875398c45"
R1 = "974b822ed7177fdb4fecb0977302304dc4b19d2abc246bda55b5fae3df3bb2b8"
SYSTEM = ctypes.CDLL(None, use_errno=True)
SYSTEM.clonefile.argtypes = SYSTEM.renamex_np.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]


class Blocked(Exception):
    pass


class DatabaseReader(Blocked):
    pass


def require(ok, reason):
    if not ok:
        raise Blocked(reason)


def exists(path):
    return os.path.lexists(path)


def owned(path, kind=stat.S_ISDIR):
    info = path.lstat()
    require(kind(info.st_mode) and info.st_uid == os.getuid() and path.resolve(strict=True) == path,
            "Unsafe update path or owner")
    return info


def regular(path):
    info = owned(path, stat.S_ISREG)
    require(info.st_nlink == 1, "Unexpected hard link")
    return info


def read(path):
    require(regular(path).st_size <= 65536, "Oversized record")
    return json.loads(path.read_bytes())


def sync(path):
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def save(path, record, staging=None):
    payload = json.dumps(record).encode()
    if path.name=='restore-prepare.json':
        require(len(payload)<=65536,'Recovery preparation record is too large')
    with tempfile.NamedTemporaryFile(dir=staging or path.parent, delete=False) as tmp:
        tmp.write(payload)
        tmp.flush()
        os.fsync(tmp.fileno())
    os.replace(tmp.name, path)
    sync(path.parent)
    if staging:
        sync(staging)


def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def command(*args):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          timeout=90).stdout.decode(errors="surrogateescape").strip()


def verify_signer(app, identifier):
    requirement = f'identifier "{identifier}" and certificate leaf = H"{LEAF}"'
    command('/usr/bin/codesign', '--verify', '--strict', '-R', '=' + requirement, app)
    require(command('/usr/bin/codesign', '-d', '-r-', app) == 'designated => ' + requirement,
            'Unstable designated requirement')


def verify_identity(app, info):
    integrity = info.get('ElectronAsarIntegrity', {}).get('Resources/app.asar', {})
    require(integrity.get('algorithm') == 'SHA256' and re.fullmatch('[a-f0-9]{64}', integrity.get('hash', '')),
            'Missing Electron integrity metadata')
    verify_signer(app, 'com.orca-custom.app')
    for path, suffix, name in (
        ('Helpers/Orca Agents.app', '', 'Orca Agents'),
        ('Resources/Orca Computer Use.app', '.computer-use', 'orca-computer-use-macos'),
        ('Resources/Orca Menu Bar.app', '.menu-bar', 'orca-menu-bar'),
    ):
        helper = app / 'Contents' / path
        owned(helper)
        plist = helper / 'Contents/Info.plist'
        regular(plist)
        regular(helper / 'Contents/MacOS' / name)
        identity = 'com.orca-custom.app' + suffix
        metadata = plistlib.loads(plist.read_bytes())
        require(metadata['CFBundleIdentifier'] == identity and metadata['CFBundleExecutable'] == name,
                'Invalid helper identity')
        if suffix == '.computer-use':
            require(metadata['CFBundleName'] == metadata['CFBundleDisplayName'] == 'Orca Custom Computer Use',
                    'Invalid Computer Use display name')
        verify_signer(helper, identity)
        command('/usr/bin/codesign', '--verify', '--deep', '--strict', helper)


def bundle(app, version, legacy=False):
    owned(app)
    files = ["MacOS/Orca Custom", "Info.plist", "Resources/app.asar",
             "Resources/orca-custom/snapshot.json", "Resources/orca-custom/update.mjs",
             "Resources/orca-custom/install.py", "Resources/orca-custom/policy.mjs", "_CodeSignature/CodeResources"]
    contents = app / 'Contents'
    controls = ('Resources/orca-custom/install.py', 'Resources/orca-custom/policy.mjs')
    prior = legacy and not any(exists(contents / name) for name in controls)
    if prior:
        files = [name for name in files if name not in controls]
    for name in files:
        regular(contents / name)
    info = plistlib.loads((contents / "Info.plist").read_bytes())
    require(info["CFBundleIdentifier"] == "com.orca-custom.app" and
            info["CFBundleExecutable"] == "Orca Custom" and
            info["CFBundleShortVersionString"] == version and
            info["CFBundleURLTypes"][0]["CFBundleURLSchemes"][0] == "orca-custom" and
            command("/usr/bin/lipo", "-archs", app / EXE) == "arm64" and
            os.access(app / CLI, os.X_OK), "Unexpected custom package")
    command('/usr/bin/codesign', '--verify', '--deep', '--strict', app)
    fingerprint = hashlib.sha256(''.join(digest(contents / f) for f in files).encode()).hexdigest()
    if legacy and version == '1.4.310' and fingerprint == (PRE_INSTALL if prior else R1):
        return fingerprint
    require(not prior and app.name == APP, 'Unrecognized legacy package')
    regular(app / CLI)
    require(not any(exists(contents / 'Resources' / name) for name in
                    ('app-update.yml', 'orca_shipit_scheduling.node')), 'Unexpected native feed')
    verify_identity(app, info)
    return fingerprint


def clone(source, target):
    if SYSTEM.clonefile(os.fsencode(source), os.fsencode(target), 1):
        raise Blocked("APFS clone failed. Free space or check the volume and retry.")


def exchange(current, candidate):
    if SYSTEM.renamex_np(os.fsencode(current), os.fsencode(candidate), 2):
        raise Blocked("Atomic package exchange failed")
    sync(current.parent)
    sync(candidate.parent)


def space(root):
    require(shutil.disk_usage(root).free >= 4 * 1024**3, "At least 4 GiB free required before switching")


def manifest(roots, target=None, live=False):
    h = hashlib.sha256()
    for name, source in roots.items():
        owned(source)
        if target:
            (target / name).mkdir()
        for directory, folders, files in os.walk(source, onerror=lambda error: require(False, "Cannot scan data")):
            folders.sort()
            for child in sorted(folders + files):
                path = Path(directory) / child
                rel = path.relative_to(source)
                mode = path.lstat().st_mode
                if stat.S_ISSOCK(mode):
                    continue
                if (target or live) and name == 'data' and str(rel) in ('.profile-state-access/maintenance', 'custom-updates/build-home') and stat.S_ISDIR(mode):
                    folders.remove(child)
                    continue
                dest = target / name / rel if target else None
                if stat.S_ISDIR(mode):
                    value = 'dir'
                    if dest:
                        dest.mkdir(mode=stat.S_IMODE(mode))
                else:
                    require(stat.S_ISREG(mode) or stat.S_ISLNK(mode), "Unsupported special file in profile")
                    if dest:
                        clone(path, dest)
                    value = 'link:' + os.readlink(path) if stat.S_ISLNK(mode) else digest(path)
                h.update(json.dumps([name, str(rel), value]).encode())
    return h.hexdigest()


def databases(data):
    active = read(data / 'orca-profile-index.json')['activeProfileId']
    require(re.fullmatch(r'[\w-]+', active), 'Invalid active profile')
    return [data / 'profiles' / active / 'profile-state.db', data / 'agent-session-domain.db',
            data / 'orchestration.db']


def database_parts(path):
    parts = {}
    for ext in ('', '-wal', '-journal'):
        part = path.with_name(path.name + ext)
        if not ext or exists(part):
            info = regular(part)
            parts[part] = (info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns)
    return parts


def check_databases(data, root, supported=None):
    # A hard stop must never strand SQLite files inside the recovery pair or live data.
    require(owned(root).st_mode & 0o077 == 0 and root != data.parent and
            not root.is_relative_to(data) and (not data.parent.name.startswith('pair-') or
            root == data.parent.parent), 'Unsafe database verification root')
    for index, path in enumerate(databases(data)):
        regular(path)
        if supported is not None:
            require(os.access(path.parent,os.W_OK|os.X_OK),'Read-only database directory')
            for ext in ('','-wal','-shm'):
                part = path.with_name(path.name + ext)
                if exists(part):
                    require(regular(part).st_mode & 0o200 and os.access(part,os.W_OK),'Read-only database')
                    os.close(os.open(part,os.O_RDWR|os.O_NOFOLLOW))
        # SQLite may need to recreate missing WAL sidecars, even for a clean read.
        live = supported is not None and all(exists(path.with_name(path.name + ext)) for ext in ('-wal','-shm'))
        with contextlib.nullcontext() if live else tempfile.TemporaryDirectory(dir=root, prefix='.db-check-') as tmp:
            if tmp:
                parts = database_parts(path)
                for part in parts:
                    clone(part, Path(tmp) / part.name)
                require(parts == database_parts(path), 'Database changed during verification')
                path = Path(tmp) / path.name
            uri = path.as_uri() + ('?mode=rw' if tmp else '?mode=ro')
            with contextlib.closing(sqlite3.connect(uri, uri=True, timeout=0.25)) as db:
                if supported is not None:
                    probes = ('domain FROM profile_state_documents','session_id FROM agent_session_records','id FROM runs')
                    require(db.execute('PRAGMA user_version').fetchone()[0] == supported[index],
                            'Database migration incomplete or requires a newer writer')
                    db.execute('SELECT '+probes[index]+' LIMIT 1').fetchone()
                else:
                    require(db.execute('PRAGMA quick_check').fetchall() == [('ok',)] and
                            db.execute('SELECT 1 FROM sqlite_master WHERE type="table" LIMIT 1').fetchone(),
                            'Database integrity check failed')


def alive(pid):
    require(type(pid) is int and pid > 1, "Invalid owner")
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False


def rpc(channel, request):
    channel.write(json.dumps(request).encode() + b"\n")
    channel.flush()
    line = channel.readline(8 * 1024 * 1024)
    require(line.endswith(b"\n"), "daemon did not answer")
    result = json.loads(line)
    require(result.get("ok") is True and result.get("id") == request.get("id"), "daemon refused request")
    return result


def verify_daemon_host(data,app,record):
    executable = Path(record['spawnerExecPath'])
    if executable == app/EXE:
        return  # Fork fallback uses the desktop as the spawning identity.
    host = executable.parents[2]
    directory = host.parent.parent
    match = re.fullmatch(r'terminal-host-([0-9a-f]{40,64})',directory.name)
    require(match and directory.parent==data/'daemon-host/macos' and
            executable==directory/'app.noindex/Orca Agents.app/Contents/MacOS/Orca Agents',
            'Unexpected terminal host location')
    regular(executable)
    verify_signer(host,'com.orca-custom.app')
    plist = host/'Contents/Info.plist'
    regular(plist)
    require(plistlib.loads(plist.read_bytes())['CFBundleShortVersionString']==record['appVersion'],
            'Terminal host version changed')
    display = subprocess.run(['/usr/bin/codesign','-dvvv','+'+str(record['pid'])],check=True,
                             stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=10).stdout.decode().splitlines()
    require('Executable='+str(executable) in display and 'CDHash='+match[1] in display,
            'Terminal host process changed')


def idle_daemon(stack, directory, app, version):
    # v74 uses two authenticated transports; the server rechecks idle atomically on retirement.
    record_path = directory / "daemon-v74.pid"
    regular(record_path)
    record = json.loads(record_path.read_bytes())
    pid = record["pid"]
    if not alive(pid):
        return None
    entry = "daemon-relay-entry.js" if directory.name == "relay" else "daemon-entry.js"
    expected = app / "Contents/Resources/app.asar.unpacked/out/main" / entry
    require(record["entryPath"] == str(expected) and record["appVersion"] == version
            and record["launchNonce"] and record["startedAtMs"], "unrecognized daemon owner or version")
    data = directory.parent.parent if directory.name=='relay' else directory.parent
    verify_daemon_host(data,app,record)
    require(owned(directory).st_mode & 0o077 == 0, "unsafe daemon runtime directory")
    token_path = directory / "daemon-v74.token"
    require(regular(token_path).st_mode & 0o077 == 0, "daemon token permissions")
    token = token_path.read_text().strip()
    require(token, "missing daemon token")
    endpoint = directory / "daemon-v74.sock"
    if len(os.fsencode(endpoint)) > 103:
        short = Path("/private/tmp") / (".orca-daemon-%s" % os.getuid())
        require(owned(short).st_mode & 0o077 == 0, "unsafe daemon socket directory")
        endpoint = short / hashlib.sha256(os.fsencode(directory)).hexdigest()[:12] / endpoint.name
    require(owned(endpoint.parent).st_mode & 0o077 == 0, "unsafe daemon endpoint")
    owned(endpoint, stat.S_ISSOCK)
    client = str(uuid.uuid4())
    for role in ("control", "stream"):
        sock = stack.enter_context(socket.socket(socket.AF_UNIX))
        sock.settimeout(5)
        sock.connect(str(endpoint))
        channel = stack.enter_context(sock.makefile("rwb"))
        hello = rpc(channel, dict(type="hello", version=74, token=token, clientId=client, role=role))
        identity = hello["daemonIdentity"]
        require(all(identity.get(key) == record[key] for key in
                    ("pid", "startedAtMs", "entryPath", "launchNonce", "appVersion", "spawnerExecPath")),
                "daemon identity changed")
        if role == "control":
            control = channel
    sessions = rpc(control, dict(id="1", type="listSessions"))["payload"]
    require_idle(pid, sessions)
    require(read(record_path)==record,'Terminal owner changed')
    return pid, control


def require_idle(pid, sessions):
    terminals, live, running = sessions["sessions"], sessions["liveRelays"], sessions["runningRelays"]
    pending = sessions.get("outstandingRelays", 0)
    require(isinstance(terminals, list) and type(live) is type(running) is type(pending) is int and
            0 <= running <= live and 0 <= pending <= live,
            "invalid daemon inventory")
    if terminals or live:
        raise Blocked('busy')


def daemons(data, app, version, retire):
    verified = set()
    for d in (data / "daemon", data / "daemon/relay"):
        if not exists(d):
            continue
        owned(d)
        for path in d.glob("daemon-v*.pid"):
            if alive(read(path)["pid"]):
                require(path.name == 'daemon-v74.pid', 'busy')
                with contextlib.ExitStack() as stack:
                    item = idle_daemon(stack, d, app, version)
                    if item:
                        verified.add(item[0])
                    if item and retire:
                        pid, channel = item
                        require(rpc(channel, dict(id="2", type="shutdownIfIdle"))['payload']['retiring'] is True,
                                'busy')
                        wait_exit(pid, 15)
    return verified


def wait_exit(pid, seconds, cancel=None):
    with contextlib.closing(select.kqueue()) as queue:
        try:
            queue.control([select.kevent(pid, filter=select.KQ_FILTER_PROC,
                           flags=select.KQ_EV_ADD | select.KQ_EV_ONESHOT, fflags=select.KQ_NOTE_EXIT)], 0, 0)
        except ProcessLookupError:
            return
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            require(not cancel or not exists(cancel), "Restart cancelled")
            if queue.control(None, 1, 0.25):
                return
        raise Blocked("Timed out waiting for clean exit")


def check_instances(app, desktop=None, daemons=(), recovery_parent=None):
    for line in command('/bin/ps', '-ww', '-axo', 'pid=,ppid=,comm=').splitlines():
        fields = line.strip().split(maxsplit=2)
        require(len(fields) == 3, "Cannot verify running applications")
        pid, parent, exe = int(fields[0]), int(fields[1]), Path(fields[2])
        if exe.name not in ('Orca', 'Orca Custom', 'orcad'):
            continue
        if pid == recovery_parent and exe == app/EXE:
            continue
        # Electron-as-Node children and authenticated idle daemons must be gone *after* quit.
        require(desktop and (pid in daemons or (exe == app/EXE and desktop in (pid, parent))),
                'busy')


def writer_exited(pid, receipt, trial_app=None):
    try:
        try:
            if not alive(pid):
                return True
        except PermissionError:
            # A different numeric UID can disprove ownership even if ps hides the full path.
            fields = command('/bin/ps','-p',str(pid),'-o','uid=,comm=').split(maxsplit=1)
            return (len(fields)==2 and fields[0].isdecimal() and int(fields[0]) != os.getuid()
                    and Path(fields[1].strip('()')).name not in ('','?','-','Orca','Orca Custom','orcad'))
        if trial_app is not None:
            exe = command('/bin/ps','-p',str(pid),'-o','comm=')
            if exe.startswith('/') and exe != str(trial_app/EXE):
                return True
        return started_after_receipt(pid,receipt)
    except subprocess.CalledProcessError:
        # A failed ps lookup alone is not proof of exit.
        try:
            return not alive(pid)
        except PermissionError:
            return False


def process_snapshot(pid):
    # Darwin PROC_PIDTBSDINFO includes microsecond start time, unlike ps lstart.
    lib = ctypes.CDLL('/usr/lib/libproc.dylib',use_errno=True)
    info = ctypes.create_string_buffer(136)
    path = ctypes.create_string_buffer(4096)
    require(lib.proc_pidinfo(pid,3,0,info,len(info)) == len(info) and
            lib.proc_pidpath(pid,path,len(path)) > 0, 'Process identity unavailable')
    fields = struct.unpack('=12I48s6I2Q',info.raw)
    require(fields[3] == pid and fields[5] == fields[7] == fields[9] == os.getuid() and fields[-2] > 0,
            'Unexpected process identity')
    return fields[4], fields[-2:], Path(os.fsdecode(path.value))


def dialog_snapshot(app, parent):
    require(os.getppid() == parent, 'Recovery dialog changed')
    main = process_snapshot(parent)
    require(main[2] == app/EXE, 'Not the current recovery dialog')
    regular(main[2])
    family = {parent:main}
    helpers = set()
    for suffix in ('',' (GPU)',' (Renderer)',' (Plugin)'):
        name = 'Orca Custom Helper'+suffix
        helpers.add(app/'Contents/Frameworks'/(name+'.app')/'Contents/MacOS'/name)
    for line in command('/bin/ps','-ww','-axo','pid=,ppid=,comm=').splitlines():
        fields = line.strip().split(maxsplit=2)
        require(len(fields)==3, 'Cannot verify helper processes')
        pid,ppid,exe = int(fields[0]),int(fields[1]),Path(fields[2])
        if exe not in helpers:
            require(not (ppid == parent and exe.name.startswith('Orca Custom Helper')),
                    'Ambiguous recovery helper')
            continue
        child = process_snapshot(pid)
        require(pid not in family and ppid == child[0] == parent and child[1] >= main[1]
                and child[2] == exe, 'Unrecognized recovery helper')
        regular(exe)
        family[pid] = child
    return family


def no_writers(roots, app, recovery_parent=None):
    check_instances(app, recovery_parent=recovery_parent)
    for name in ('orcad.lock', 'orca-runtime.json'):
        lock = roots['data']/name
        if exists(lock):
            owner = read(lock)
            if name == 'orcad.lock':
                require(owner.get('identity') == str(os.getuid()) and
                        owner.get('machineIdentity') == machine_identity() and
                        owner.get('host') == socket.gethostname(), 'Unrecognized orcad lock')
            else:
                require(isinstance(owner.get('runtimeId'),str) and owner['runtimeId'] and
                        type(owner.get('startedAt')) is int and owner['startedAt']>0 and
                        owner.get('host',socket.gethostname()) == socket.gethostname() and
                        ('machineIdentity' not in owner or owner['machineIdentity'] == machine_identity()),
                        'Unrecognized runtime metadata')
            require(writer_exited(owner['pid'],lock) and read(lock)==owner, 'Desktop or service still active')
    family = dialog_snapshot(app,recovery_parent) if recovery_parent else {}
    check_handles([*roots.values(), app], writers=True, recovery_app=(family,app))
    if recovery_parent:
        check_instances(app, recovery_parent=recovery_parent)
        require(dialog_snapshot(app,recovery_parent) == family, 'Recovery process changed during inspection')


# Electron 45.6.1 ships exactly these locale directories under Versions/A/Resources.
ELECTRON_PAKS = {'resources.pak','chrome_100_percent.pak','chrome_200_percent.pak'} | {
    f'{locale}{variant}.lproj/locale.pak'
    for locale in ('af am ar bg bn ca cs da de el en en_GB es es_419 et fa fi fil fr gu he hi hr hu '
                   'id it ja kn ko lt lv ml mr ms nb nl pl pt_BR pt_PT ro ru sk sl sr sv sw ta te th '
                   'tr uk ur vi zh_CN zh_TW').split()
    for variant in ('','_FEMININE','_MASCULINE','_NEUTER')
}
ELECTRON_RESOURCES = ELECTRON_PAKS | {'icudtl.dat','v8_context_snapshot.arm64.bin'}


def dialog_handle(app, executable, name, fd, access):
    path = Path(name)
    if str(path) != name or not path.is_relative_to(app) or '..' in path.parts:
        return False
    relative = path.relative_to(app).as_posix()
    # Darwin lsof reports blank access for executable text mappings.
    text = fd == 'txt' and access in ('r',' ')
    if text and (path == executable or relative in (
            'Contents/Frameworks/Squirrel.framework/Versions/A/Squirrel',
            'Contents/Frameworks/Mantle.framework/Versions/A/Mantle',
            'Contents/Frameworks/ReactiveObjC.framework/Versions/A/ReactiveObjC',
            'Contents/Frameworks/Electron Framework.framework/Versions/A/Electron Framework',
            'Contents/Frameworks/Electron Framework.framework/Versions/A/Libraries/libffmpeg.dylib')):
        regular(path)
        return True
    if not text and not (fd and fd.isascii() and fd.isdecimal() and access == 'r'):
        return False
    resources = 'Contents/Frameworks/Electron Framework.framework/Versions/A/Resources/'
    if relative == 'Contents/Resources/app.asar' or (relative.startswith(resources) and
            relative[len(resources):] in ELECTRON_RESOURCES):
        return not regular(path).st_mode & 0o111
    return False


def code_display(target, arch=None):
    options = ['--arch',arch] if arch else []
    return subprocess.run(['/usr/bin/codesign','-dvvv',*options,target],check=True,stdout=subprocess.PIPE,
                          stderr=subprocess.STDOUT,timeout=10).stdout.decode()


def matching_code(exe, pid, identifier, arch=None):
    disk = code_display(exe,arch) if arch else code_display(exe)
    if arch and re.findall('^Format=(.*)$',disk,re.M) != [f'Mach-O thin ({arch})']:
        return False
    live = code_display('+'+str(pid))
    for key, pattern in [('Executable',re.escape(str(exe))),
                         ('Identifier',identifier),
                         ('CDHash',r'[a-f0-9]{40,64}')]:
        values = re.findall('^'+key+'=(.*)$',disk,re.M)
        if (len(values)!=1 or not re.fullmatch(pattern,values[0]) or
                re.findall('^'+key+'=(.*)$',live,re.M)!=values):
            return False
    return True


def tccd_reader(pid):
    exe = Path('/System/Library/PrivateFrameworks/TCC.framework/Support/tccd')
    try:
        identity = process_snapshot(pid)
        if identity[2] != exe or exe.resolve(strict=True) != exe:
            return False
        original = exe.stat()
        if not stat.S_ISREG(original.st_mode) or original.st_uid != 0 or original.st_mode & 0o022:
            return False
        # The VM can run arm64e while codesign defaults to the arm64e.x1 slice.
        command('/usr/bin/codesign','--verify','--strict','--all-architectures',
                '-R','=anchor apple and identifier "com.apple.tccd"',exe)
        return (any(matching_code(exe,pid,r'com\.apple\.tccd',arch) for arch in ('arm64e','arm64e.x1'))
                and process_snapshot(pid) == identity and os.path.samestat(original,exe.stat()))
    except (Blocked,OSError,subprocess.SubprocessError,ValueError,RuntimeError):
        return False


def crashpad_mapping(app, pid, name):
    # A detached installer can outlive Electron while its Crashpad handler still maps itself.
    exe = app/'Contents/Frameworks/Electron Framework.framework/Versions/A/Helpers/chrome_crashpad_handler'
    if name != str(exe):
        return False
    try:
        identity = process_snapshot(pid)
        original = regular(exe)
        alias = exe.parents[3]/'Helpers'/exe.name
        if (identity[2] not in (exe,alias) or identity[2].resolve(strict=True) != exe
                or not original.st_mode & 0o111):
            return False
        verify_signer(app,'com.orca-custom.app')
        command('/usr/bin/codesign','--verify','--deep','--strict',app)
        if not matching_code(exe,pid,r'chrome_crashpad_handler(?:-[a-f0-9]{40})?'):
            return False
        return process_snapshot(pid)==identity and os.path.samestat(original,regular(exe))
    except (Blocked,OSError,subprocess.SubprocessError,ValueError,RuntimeError):
        return False


def check_handles(directories, writers=False, recovery_app=None, retiring=None):
    reader = False
    paths = tuple(map(str, directories))
    prefixes = tuple(path+'/' for path in paths)
    fields = command('/usr/sbin/lsof', '-nP', '-F0pfatn', '-u', str(os.getuid()))
    require(fields.startswith('p'), "Could not verify open files")
    pid = fd = access = kind = None
    for field in fields.split('\0'):
        field = field.lstrip('\n')
        if field.startswith(('p','f')):
            if field.startswith('p'):
                pid = int(field[1:])
            fd = field[1:] if field.startswith('f') else None
            access = kind = None
        elif field.startswith('a'):
            access = field[1:]
        elif field.startswith('t'):
            kind = field[1:]
        elif field.startswith('n') and (field[1:] in paths or field[1:].startswith(prefixes)):
            if recovery_app and pid in recovery_app[0] and kind != 'DIR':
                if kind == 'REG' and dialog_handle(recovery_app[1],recovery_app[0][pid][2],field[1:],fd,access):
                    continue
                raise Blocked("Orca data or application is still in use")
            if (writers and recovery_app and kind=='REG' and fd=='txt' and access in (' ','r')
                    and crashpad_mapping(recovery_app[1],pid,field[1:])):
                continue
            # Finder, Spotlight and inherited working directories are not file writers.
            # Mappings, executable text, database readers and unknown modes still block.
            if writers and kind == 'DIR' and access not in ('w','u'):
                continue
            if kind == 'REG' and fd and fd.isdecimal() and access == 'r':
                if retiring and field[1:] == str(retiring/APP/EXE) and tccd_reader(pid):
                    continue
                if writers:
                    if re.search(r'\.(?:db|sqlite[0-9]*)(?:-|$)', field[1:], re.I):
                        reader = True
                    continue
            raise Blocked("Orca data or application is still in use")
    if reader:
        raise DatabaseReader("Orca data or application is still in use")


def wait_for_writers(roots, app, maintenance_record=None):
    deadline = time.monotonic() + 30
    waited = False
    while True:
        if waited and maintenance_record is not None:
            base = roots['data']/'.profile-state-access'
            require(release_maintenance(roots['data'],maintenance_record,False,True) == base/'maintenance',
                    'Maintenance changed while waiting')
            check_participants(base)
            if 'contents' in maintenance_record:
                require(manifest(roots,live=True) == maintenance_record['contents'], 'Data changed while waiting')
        try:
            no_writers(roots, app)
            break
        except Blocked as error:
            if maintenance_record is not None and not isinstance(error,DatabaseReader):
                raise
            if time.monotonic() >= deadline:
                raise
            waited = True
            time.sleep(0.5)


def process_identity(pid):
    result = subprocess.run(['/bin/ps', '-p', str(pid), '-o', 'lstart='], check=True, timeout=3,
                            env={'TZ':'UTC', 'LC_ALL':'C'}, stdout=subprocess.PIPE)
    seconds = calendar.timegm(time.strptime(result.stdout.decode().strip(), '%a %b %d %H:%M:%S %Y'))
    return 'darwin-utc-start-ms:' + str(seconds*1000)


def machine_identity():
    value = re.search(r'"IOPlatformUUID"\s*=\s*"([\da-fA-F-]{36})"',
                      command('/usr/sbin/ioreg','-rd1','-c','IOPlatformExpertDevice'))
    require(value and uuid.UUID(value[1]).int, 'Cannot establish maintenance machine')
    return value[1].lower()


def boot_identity():
    value = command('/usr/sbin/sysctl', '-n', 'kern.bootsessionuuid')
    require(uuid.UUID(value).int, 'Cannot establish maintenance boot')
    return value


def owner_exited(owner, info):
    require(owner['platform']=='darwin' and owner['machineIdentity']==machine_identity(),
            'Unrecognized maintenance machine')
    pid = owner['pid']
    if owner['bootIdentity'] != boot_identity():
        boot = re.search(r'sec = (\d+)',command('/usr/sbin/sysctl','-n','kern.boottime'))
        return bool(boot and info.st_birthtime < int(boot[1]))
    # EPERM and an unreadable process start time are not evidence of exit.
    return not alive(pid) or process_identity(pid) != owner['processStartIdentity']


def lock_identity(info):
    return [info.st_ino, info.st_birthtime]


def release_maintenance(data, record, recovering, check_only=False):
    token = transaction(record)
    base = data/'.profile-state-access'
    lock = base/'maintenance'
    staged = base/('.update-'+token)
    proof = record.get('maintenance')
    if not proof:
        require(not exists(lock), 'Unrecognized profile lock')
        return
    if not exists(lock) and not exists(staged):
        return
    path = lock if exists(lock) else staged
    owned(base)
    info = owned(path)
    require(lock_identity(info)==proof['directory'] and proof['owner']['token']==token
            and not (path==lock and exists(staged)), 'Maintenance identity changed')
    owner = path/(token+'.owner')
    entries = list(path.iterdir())
    require((path==staged and not entries) or (entries==[owner] and read(owner)==proof['owner']),
            'Unknown maintenance owner')
    if recovering:
        require(owner_exited(proof['owner'], info), 'Maintenance owner is still active')
    if check_only:
        return path
    if path == lock:
        require(SYSTEM.renamex_np(os.fsencode(lock),os.fsencode(staged),4)==0, 'Maintenance changed')
        sync(base)
    require(lock_identity(owned(staged))==proof['directory'], 'Maintenance was replaced')
    if entries:
        require(read(staged/owner.name)==proof['owner'], 'Maintenance owner changed')
        (staged/owner.name).unlink()
    staged.rmdir()
    sync(base)


def check_participants(base):
    owned(base/'participants')
    for folder in (base/'participants').iterdir():
        owned(folder)
        for entry in folder.iterdir():
            owner = read(entry)
            require(re.fullmatch('[a-f0-9-]{36}',folder.name) and folder.name == owner.get('token') and
                    entry.name == folder.name+'.owner' and owner.get('pidNamespace') is None and
                    owner.get('platform') == 'darwin' and owner.get('machineIdentity') == machine_identity()
                    and (owner.get('bootIdentity') == boot_identity() or owner.get('host') == socket.gethostname()),
                    'Unrecognized profile participant')
            require(writer_exited(owner['pid'],entry) and read(entry)==owner, 'Profile writer still active')


@contextlib.contextmanager
def maintenance(data, root, record, journal=None):
    journal = journal or root/'active.json'
    token = transaction(record)
    base = data/'.profile-state-access'
    owned(base)
    lock = base/'maintenance'
    staged = base/('.update-'+token)
    require(not exists(lock) and not exists(staged), 'Profile maintenance already active')
    if record.pop('maintenance',None):
        # A second acquisition must not attribute its staging directory to the first owner.
        save(journal,record)
    owner = dict(token=token,pid=os.getpid(),host=socket.gethostname(),platform='darwin',pidNamespace=None,
                 machineIdentity=machine_identity(),bootIdentity=boot_identity(),
                 processStartIdentity=process_identity(os.getpid()))
    staged.mkdir(mode=0o700)
    try:
        record['maintenance']=dict(owner=owner,directory=lock_identity(owned(staged)))
        save(journal,record)
        save(staged/(token+'.owner'),owner,staging=root)
        require(SYSTEM.renamex_np(os.fsencode(staged),os.fsencode(lock),4)==0,'Profile maintenance already active')
        sync(base)
        check_participants(base)
        yield
    finally:
        if record.get('maintenance'):
            # Keep the barrier until the durable state rules out rollback or the old app is back.
            if record['phase'] not in ('swapping','restoring'):
                release_maintenance(data,record,False)
        else:
            staged.rmdir()


def transaction(record):
    token = record['id']
    require(str(uuid.UUID(token)) == token and re.fullmatch(r'\d+\.\d+\.\d+', record['version'])
            and record['format'] == MANAGED, "Invalid installer record")
    if 'migration' in record:
        require(record['migration'] == MIGRATION and 'bootstrap' not in record and
                record['previous'] == record['version'] == '1.4.310' and record['old'] == R1 and
                re.fullmatch('[0-9a-f]{64}',record['digest']) and record['digest'] != R1,
                'Invalid r1 migration')
    return token


def legacy_source(record):
    # r1 interprets bootstrap=True as a six-file digest. Its own full bundle needs all eight.
    return record.get('bootstrap') is True or record.get('migration') == MIGRATION


def migration_pair(root, record):
    # r1 recursively removes pair-<id> on rollback. Publish only while the new app owns recovery.
    return root/('.r1-'+transaction(record))


def move_pair(source, target, record):
    require(lock_identity(owned(source)) == record['pairIdentity'] and
            SYSTEM.renamex_np(os.fsencode(source),os.fsencode(target),4) == 0, 'Recovery pair changed')
    sync(target.parent)
    return target


def save_backup_record(path, payload, record):
    # Stage outside the pair, so even a crash before journaling cannot contaminate its contents.
    root = path.parent.parent
    content = json.dumps(payload).encode()
    with tempfile.NamedTemporaryFile(dir=root, prefix='.backup-'+transaction(record)+'-', delete=False) as tmp:
        record['pendingFile'] = dict(name=Path(tmp.name).name,identity=lock_identity(os.fstat(tmp.fileno())),
                                     digest=hashlib.sha256(content).hexdigest())
        save(root/'active.json',record)
        tmp.write(content)
        tmp.flush()
        os.fsync(tmp.fileno())
    os.replace(tmp.name,path)
    sync(path.parent)
    sync(root)
    record.pop('pendingFile')


def remove_pending_file(root,record):
    proof = record.get('pendingFile')
    if not proof:
        return
    name = proof['name']
    require(Path(name).name == name and name.startswith('.backup-'+transaction(record)+'-'),
            'Invalid backup staging path')
    path = root/name
    if exists(path):
        info = path.lstat()
        if (stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == os.getuid() and
                lock_identity(info) == proof['identity'] and digest(path) == proof['digest']):
            path.unlink()


def backup(pair, roots, record):
    if 'migration' in record:
        # r1 can clear active.json at any point. Publish the private path only after its proof.
        with tempfile.TemporaryDirectory(dir=pair.parent,prefix='.pending-pair-') as tmp:
            staged = Path(tmp)
            record['pairIdentity'] = lock_identity(owned(staged))
            save(pair.parent/'r1-cleanup.json',record)
            save(pair.parent/'active.json',record)
            move_pair(staged,pair,record)
    else:
        pair.mkdir(mode=0o700)
        record['pairIdentity'] = lock_identity(owned(pair))
        save(pair.parent/'active.json', record)
    save_backup_record(pair/'owner.json', dict(id=transaction(record), format=MANAGED), record)
    expected = manifest(roots, pair)
    copies = {name: pair/name for name in roots}
    require(manifest(copies) == expected, "Backup verification failed")
    check_databases(pair/'data', pair.parent)
    require(manifest(roots,live=True) == expected, "Data changed during backup")
    record['contents'] = expected
    save_backup_record(pair/'verified.json', record, record)


def verify_pair(pair, record):
    token = transaction(record)
    identity = lock_identity(owned(pair))
    require(record.get('pairIdentity', identity) == identity, 'Recovery directory changed')
    verified = read(pair/'verified.json')
    if 'migration' in record or 'migration' in verified:
        require(all(verified.get(k) == record.get(k) for k in
                    ('id','migration','previous','version','old','digest','pairIdentity')),
                'Migration recovery identity changed')
    if exists(pair/'.DS_Store'):
        regular(pair/'.DS_Store')
    require(read(pair/'owner.json') == dict(id=token, format=MANAGED) and
            set(p.name for p in pair.iterdir()) - {'.DS_Store'} == {'data', 'dot-orca', 'owner.json', 'verified.json', APP}
            and verified['contents'] == record['contents']
            and manifest({'data':pair/'data', 'dot-orca':pair/'dot-orca'}) == record['contents']
            and bundle(pair/APP, record['previous'],legacy_source(record)) == record['old'], "Recovery copy changed; keeping it")


def register_bootstrap(root, token, previous, current):
    # Only a separately verified pair staged inside our private root can be adopted.
    pair=root/('pair-'+token)
    record=dict(format=MANAGED,id=token,previous=previous,version=current,bootstrap=True)
    transaction(record)
    require(not exists(root/'active.json') and not exists(root/'last.json') and
            re.fullmatch(r'\d+\.\d+\.\d+',previous) and owned(pair).st_mode & 0o077==0,
            'Invalid bootstrap pair')
    entries = {p.name for p in pair.iterdir()}
    required = {APP,'data','dot-orca'}
    owner = dict(id=token,format=MANAGED)
    require(entries in (required, required | {'owner.json'}, required | {'owner.json','verified.json'})
            and ('owner.json' not in entries or read(pair/'owner.json') == owner), 'Invalid bootstrap pair')
    check_databases(pair/'data',root)
    record['old']=bundle(pair/APP,previous,True)
    record['contents']=manifest({'data':pair/'data','dot-orca':pair/'dot-orca'})
    if 'owner.json' not in entries:
        save(pair/'owner.json',owner,staging=root)
    if 'verified.json' not in entries:
        save(pair/'verified.json',record,staging=root)
    else:
        require(read(pair/'verified.json') == record, 'Bootstrap verification changed')
    publish_pair(root,record)


def deletion_entry(info, key, fd, name, prior):
    entry = [info.st_mode, *lock_identity(info)]
    if stat.S_ISDIR(info.st_mode):
        return entry
    if info.st_nlink > 1 or (prior and isinstance(prior[-1],str)):
        # Unlinking a sibling changes ctime. Pin content instead for bundle-internal links.
        require(key.startswith(APP+'/') and stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid(),
                'Unexpected recovery hard link')
        with os.fdopen(os.open(name,os.O_RDONLY|os.O_NOFOLLOW,dir_fd=fd),'rb') as stream:
            require(os.path.samestat(info,os.fstat(stream.fileno())), 'Recovery file replaced')
            h = hashlib.sha256()
            for block in iter(lambda:stream.read(1024*1024),b''):
                h.update(block)
        return entry + [info.st_size, info.st_mtime_ns, h.hexdigest()]
    return entry + [info.st_size, info.st_ctime_ns]


def deletion_inventory(pair, expected):
    files = {}
    links = Counter()
    counts = {}
    for directory, folders, names, fd in os.fwalk(pair):
        for name in folders + names:
            key = str((Path(directory)/name).relative_to(pair))
            if key == '.DS_Store':
                regular(pair/key)
                continue
            info = os.stat(name, dir_fd=fd, follow_symlinks=False)
            entry = deletion_entry(info,key,fd,name,expected.get(key,[]))
            if isinstance(entry[-1],str):
                links[info.st_ino] += 1
                counts[info.st_ino] = info.st_nlink
            files[key] = entry
    require(links == counts, 'Recovery hard link outside bundle')
    return dict(sorted(files.items())),links


def discard_pair(root, record, journal, state):
    token = transaction(record)
    pair = migration_pair(root,record) if 'migration' in record and journal != root/'last.json' else root/('pair-'+token)
    inventory = root/('.deleting-'+token)
    proof = record.get('deleting')
    if exists(pair):
        identity = lock_identity(owned(pair))
        require(record.get('pairIdentity', identity) == identity, 'Recovery directory replaced')
        # Only a committed replacement can retire the old executable despite TCC's read handle.
        retiring = pair if journal == root/'last.json' and state.get('phase') == 'committed' else None
        check_handles([pair],retiring=retiring)
        expected = {}
        if proof:
            require(proof['directory'] == identity, 'Recovery directory replaced')
            if exists(inventory):
                regular(inventory)
                require(digest(inventory) == proof['digest'], 'Deletion inventory changed')
                expected = json.loads(inventory.read_bytes())
        remaining,links = deletion_inventory(pair,expected)
        if not proof:
            require(not exists(inventory), 'Unexpected deletion inventory')
            fingerprint = hashlib.sha256(json.dumps(remaining).encode()).hexdigest()
            proof = record['deleting'] = dict(directory=identity, digest=fingerprint)
            require(len(json.dumps(state)) <= 65536, 'Recovery queue is full')
            if 'migration' in record and journal == root/'active.json':
                save(root/'r1-cleanup.json',record)
            save(journal, state)
        if not exists(inventory):
            require(hashlib.sha256(json.dumps(remaining).encode()).hexdigest() == proof['digest'],
                    'Missing deletion inventory')
            save(inventory, remaining)
            expected = remaining
        regular(inventory)
        require(digest(inventory) == proof['digest'], 'Deletion inventory changed')
        require(all(expected.get(k) == v for k,v in remaining.items()), 'Partial recovery copy changed')
        # Never follow a replaced directory or remove a file added after verification.
        for directory, folders, names, fd in os.fwalk(pair,topdown=False):
            for name in folders + names:
                key = str((Path(directory)/name).relative_to(pair))
                info = os.stat(name, dir_fd=fd, follow_symlinks=False)
                if key == '.DS_Store':
                    require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == os.getuid(),
                            'Invalid Finder metadata')
                else:
                    prior = remaining.get(key,[])
                    require(prior == deletion_entry(info,key,fd,name,prior), 'Recovery entry replaced')
                    if isinstance(prior[-1],str):
                        require(links[info.st_ino] == info.st_nlink, 'Recovery hard link changed')
                        links[info.st_ino] -= 1
                remove = os.rmdir if stat.S_ISDIR(info.st_mode) else os.unlink
                remove(name,dir_fd=fd)
        require(lock_identity(owned(pair)) == identity, 'Recovery directory replaced')
        pair.rmdir()
        sync(root)
    if proof and exists(inventory):
        regular(inventory)
        require(digest(inventory) == proof['digest'], 'Deletion inventory changed')
        inventory.unlink()
        sync(root)


def publish_pair(root, record):
    pair = root / ('pair-' + transaction(record))
    last = root / 'last.json'
    old = read(last) if exists(last) else None
    if record.get('bootstrap'):
        verify_pair(pair,record)
    queue = []
    if old:
        if transaction(old) != record['id']:
            queue.append({k:v for k,v in old.items() if k not in ('retire','maintenance')})
        prior = old.get('retire', [])
        queue.extend([prior] if isinstance(prior,dict) else prior)
    ids = [transaction(item) for item in queue]
    require(len(set(ids+[record['id']])) == len(ids)+1, 'Invalid retirement queue')
    record.pop('retire',None)
    if queue:
        record['retire'] = queue
    require(len(json.dumps(record)) <= 65536, 'Recovery queue is full')
    save(last, record)
    failure = None
    for prior in queue[:]:
        older = root / ('pair-' + prior['id'])
        try:
            try:
                older.lstat()
            except FileNotFoundError:
                if prior.get('deleting'):
                    discard_pair(root, prior, last, record)
                else:
                    require(not exists(root/('.deleting-'+prior['id'])), 'Unknown deletion inventory')
            else:
                if not prior.get('deleting'):
                    verify_pair(older, prior)
                discard_pair(root, prior, last, record)
        except (Blocked, OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
            if read(last) != record:
                raise
            failure = failure or error
            continue
        queue.remove(prior)
        if not queue:
            record.pop('retire')
        save(last, record)
    if failure:
        raise failure
    require(list(root.glob('pair-*')) == [pair], 'Check retained recovery copies')


def check_cli(home, app, version=None):
    cli = home / '.local/bin/orca'
    require(cli.is_symlink() and cli.resolve(strict=True) == app / CLI and os.access(cli, os.X_OK),
            "CLI no longer points to the current installation")
    if version:
        require(command(cli, '--version') == version, "CLI version mismatch")


def start(app, token=None):
    # No login-shell overrides, inherited Node flags or trial credentials on a normal restart.
    user = pwd.getpwuid(os.getuid())
    env = dict(HOME=user.pw_dir, USER=user.pw_name, LOGNAME=user.pw_name, SHELL=user.pw_shell,
               LANG='en_US.UTF-8', PATH='/usr/bin:/bin:/usr/sbin:/sbin')
    if token:
        env['ORCA_CUSTOM_TRIAL'] = token
    # LaunchServices inherits the clean environment. Never put trial credentials in argv.
    return subprocess.Popen(['/usr/bin/open', '-n', str(app)], cwd=app.parent, env=env, start_new_session=True,
                            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


def requested(child):
    # A failed or timed-out open may have already delivered its request to LaunchServices.
    require(child.wait(timeout=30) == 0, 'Unable to confirm launch request. Keep the recovery files.')


def pending(root, record, phase):
    save(root/'active.json', dict(record,phase=phase))
    record['phase'] = phase


def candidate_id(record):
    transaction(record)
    if 'release' not in record:
        return record['version']
    serial = record['release']['serial']
    require(type(serial) is int and 0 < serial < 2**53, 'Invalid release number')
    return record['version'] + '-r' + str(serial)


def release_info(app):
    return read(app/'Contents/Resources/orca-custom/release.json')


def check_release(app, candidate, record):
    old, new = release_info(app), release_info(candidate)
    require(new == record['release'] and
            new['version'] == record['version'] and old['version'] == record['previous'] and
            new['protocol'] == old['protocol'] == 1 and
            all(old[key] == new[key] for key in ('repository','private','key')) and
            all(re.fullmatch('[a-f0-9]{40}', new[key]) for key in ('base','commit')) and
            re.fullmatch('[a-f0-9]{64}',new['snapshot']) and
            type(old['serial']) is int and 0 < old['serial'] < new['serial'] and
            tuple(map(int,new['version'].split('.'))) >= tuple(map(int,old['version'].split('.'))) and
            (new['version'] != old['version'] or new['base'] == old['base']),
            'Invalid Custom upgrade')


def check_bundles(app, candidate, record, migration_digest=None):
    transaction(record)
    if 'migration' in record:
        require(record['digest'] == migration_digest, 'Unpinned migration target')
    require(bundle(app, record['previous'], legacy_source(record)) == record['old'] and
            bundle(candidate, record['version']) == record['digest'], "Application or candidate changed")
    if legacy_source(record):
        return  # The first-install tool pins both complete bundle fingerprints independently.
    if 'release' in record:
        return check_release(app,candidate,record)
    for name in ('snapshot.json', 'install.py', 'update.mjs','policy.mjs'):
        path = 'Contents/Resources/orca-custom/' + name
        require(digest(app/path) == digest(candidate/path), "Customizations or installer changed")


def check_partial(pair,record):
    token = transaction(record)
    verified = None
    if exists(pair):
        identity = lock_identity(owned(pair))
        require(record.get('pairIdentity', identity) == identity, 'Recovery directory changed')
        if not record.get('deleting'):
            entries = {p.name for p in pair.iterdir()}
            require(entries <= {'owner.json','verified.json','data','dot-orca',APP,'.DS_Store'} and
                    (not entries or (entries == {'.DS_Store'} and record.get('pairIdentity') == identity)
                     or read(pair/'owner.json') == dict(id=token, format=MANAGED)),
                    'Unrecognized partial backup')
            if '.DS_Store' in entries:
                regular(pair/'.DS_Store')
            for name in ('data','dot-orca'):
                if name in entries:
                    owned(pair/name)
            if 'verified.json' in entries:
                verified = read(pair/'verified.json')
                require(transaction(verified) == token and verified['old'] == record['old'] and
                        ('migration' not in record or all(verified.get(k) == record[k] for k in
                            ('migration','digest','pairIdentity','previous','version'))) and
                        manifest({'data':pair/'data','dot-orca':pair/'dot-orca'}) == verified['contents'],
                        'Recovery copy changed; keeping it')
    return verified


def undo_unlaunched(root, app, record, roots, recovering=False, recovery_parent=None):
    token = transaction(record)
    pair = root/('pair-'+token)
    if 'migration' in record:
        private = migration_pair(root,record)
        require(not (exists(private) and exists(pair)), 'Ambiguous migration backup')
        if exists(private):
            pair = private
    candidate = root/candidate_id(record)/APP
    require(record['phase'] in ('backup', 'swapping'), 'New version may have written data')
    data = roots['data']
    lock = release_maintenance(data,record,recovering,check_only=True)
    verified = check_partial(pair,record)
    legacy = legacy_source(record)
    if record['phase'] == 'swapping':
        require(verified and verified['contents'] == record['contents'], 'Missing verified recovery copy')
        owned(candidate.parent)
        in_pair = exists(pair/APP)
        require(not in_pair or not exists(candidate), 'Candidate now occupied')
        swapped = owned(app).st_ino == record['nextInode']
        # r1 unlocks before clearing its journal. Never exchange without the barrier.
        require(lock == data/'.profile-state-access/maintenance' or
                ('migration' in record and recovering and pair == private and not swapped and not in_pair),
                'Missing swap maintenance barrier')
        old = (pair/APP if in_pair else candidate) if swapped else app
        new = app if swapped else candidate
        require((swapped or not in_pair) and owned(old).st_ino == record['oldInode'] and
                owned(new).st_ino == record['nextInode'] and
                bundle(old,record['previous'],legacy) == record['old'] and
                bundle(new,record['version']) == record['digest'], 'Application or candidate changed')
        require(not exists(root/(token+'.trial')) and not exists(root/(token+'.healthy')),
                'Trial may have started')
        require(manifest(roots,live=True) == record['contents'], 'Data changed after backup')
        check_handles([pair, candidate])
        check_participants(data/'.profile-state-access')
        no_writers(roots, app, recovery_parent)
        require(release_maintenance(data,record,recovering,check_only=True) == lock, 'Maintenance changed')
        if in_pair:
            require(SYSTEM.renamex_np(os.fsencode(old),os.fsencode(candidate),4)==0, 'Candidate now occupied')
            sync(pair)
            sync(candidate.parent)
        if 'migration' in record and pair != private:
            pair = move_pair(pair,private,record)
        if swapped:
            exchange(app, candidate)
    require(owned(app).st_ino == record['oldInode'] and bundle(app, record['previous'],legacy) == record['old'],
            "Cannot prove old bundle is active")
    require(not exists(pair/APP), 'Unrecognized rollback application')
    if 'migration' in record:
        require(not exists(root/('pair-'+token)), 'Unexpected public migration backup')
    if record['phase'] == 'swapping':
        pending(root,record,'backup')
    release_maintenance(data,record,recovering)
    remove_pending_file(root,record)
    discard_pair(root,record,root/'active.json',record)
    (root/'active.json').unlink()
    sync(root)


def reverify(home,app,root,previous):
    node = home/'DevTools/runtimes/nodejs/current/bin/node'
    updater = app/'Contents/Resources/orca-custom/update.mjs'
    return json.loads(command(node,updater,'handoff',root,previous))


def quit_outcome(root, token, pid):
    ready = root/(token+'.ready')
    if exists(root/(token+'.cancel')) or not exists(ready):
        return None
    receipts = [name for name in ('closed','failed') if exists(root/(token+'.'+name))]
    if len(receipts) != 1:
        return None
    for path in (ready, root/(token+'.'+receipts[0])):
        if regular(path).st_size != len(str(pid)) or path.read_bytes() != str(pid).encode():
            return None
    return receipts[0]


def install(home, root, app, roots, token, pid, target, expected):
    require(not exists(root/'active.json') and
            command('/bin/ps', '-p', str(pid), '-o', 'comm=') == str(app/EXE), 'Desktop changed')
    previous = plistlib.loads((app/'Contents/Info.plist').read_bytes())['CFBundleShortVersionString']
    old = bundle(app, previous)
    require(reverify(home,app,root,previous) == dict(phase='ready',version=target,digest=expected)
            and re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+-r[1-9][0-9]*',target), 'Candidate changed')
    candidate = root/target/APP
    release = release_info(candidate)
    version = release['version']
    data = roots['data']
    space(root)
    require(all(owned(p).st_dev == root.stat().st_dev for p in [app,candidate,*roots.values()]),
            'An APFS volume shared by the app and both data roots is required')
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        clone(root/'ready.json', Path(tmp)/'test')
    check_cli(home, app)
    record = dict(format=MANAGED, id=token, previous=previous, old=old, release=release,
                  version=version, digest=expected, oldInode=app.stat().st_ino,
                  nextInode=candidate.stat().st_ino)
    require(candidate_id(record) == target, 'Candidate ID changed')
    check_bundles(app, candidate, record)
    check_instances(app, pid, daemons(data, app, previous, False))
    record['recovery'] = ensure_recovery(root,Path(__file__)).name
    save(root/(token+'.ready'), pid)
    cancel = root/(token+'.cancel')
    wait_exit(pid, 240, cancel)
    require(quit_outcome(root,token,pid)=='closed', 'Orca could not finish closing. No update was installed. Please try again.')
    switch(home, root, app, roots, record)


def switch(home, root, app, roots, record, migration_digest=None):
    token = transaction(record)
    version, previous, expected = record['version'], record['previous'], record['digest']
    candidate, pair, data = root/candidate_id(record)/APP, root/('pair-'+token), roots['data']
    if 'migration' in record:
        require(not exists(pair) and not exists(migration_pair(root,record)), 'Migration pair already exists')
        check_bundles(app,candidate,record,migration_digest)
        pair = migration_pair(root,record)
    pending(root, record, 'backup')
    try:
        daemons(data, app, previous, True)
        wait_for_writers(roots, app)
        with maintenance(data, root, record):
            wait_for_writers(roots, app, record)
            space(root)
            backup(pair, roots, record)
            check_cli(home, app)
            check_bundles(app, candidate, record, migration_digest)
            wait_for_writers(roots, app, record)
            space(root)
            pending(root, record, 'swapping')
            exchange(app, candidate)
            require(bundle(app, version) == expected and bundle(candidate, previous, legacy_source(record)) == record['old'],
                    'Post-swap verification failed')
            os.rename(candidate, pair/APP)
            sync(pair)
            sync(candidate.parent)
            if 'migration' in record:
                pair = move_pair(pair,root/('pair-'+token),record)
            check_cli(home, app)
            wait_for_writers(roots, app, record)
            pending(root, record, 'trial')
        try:
            child = start(app, token)
        except OSError as error:
            # Only exec refusal, never an exit code, timeout or missing health receipt, proves no launch.
            if (error.errno in (errno.ENOENT, errno.ENOEXEC, errno.EACCES, errno.EPERM)
                    and not exists(root/(token+'.trial'))):
                with maintenance(data, root, record):
                    no_writers(roots, app)
                    require(not exists(root/(token+'.trial')) and manifest(roots,live=True) == record['contents'],
                            'Trial or data changed')
                    pending(root, record, 'swapping')
            raise
        if 'migration' in record:
            return child  # The external driver releases both locks before waiting for commit.
        requested(child)
    except Exception:
        if record['phase'] != 'trial':
            undo_unlaunched(root, app, record, roots)
        raise


def clean_candidates(root, version, serial=0):
    for directory in root.iterdir():
        release = re.fullmatch(r'([0-9]+\.[0-9]+\.[0-9]+)-r([1-9][0-9]*)(\.failed\.json)?',directory.name)
        if release:
            if int(release[2]) > serial:
                continue
            if release[3]:
                failure = read(directory)
                if failure.get('format')=='orca-custom-build-v1' and failure.get('version')+'.failed.json'==directory.name:
                    directory.unlink()
                continue
            owned(directory)
            receipt = directory/'.orca-candidate.json'
            if not exists(receipt):
                continue
            saved = read(receipt)
            payload = saved['envelope']['payload']
            pin = root/('release-'+release[2]+'.sha')
            regular(pin)
            require(hashlib.sha256(payload.encode()).hexdigest()==pin.read_text() and
                    saved['version']==directory.name and saved['digest']==json.loads(payload)['digest'],
                    'Release receipt changed')
            staged = directory/APP
            if exists(staged):
                require(bundle(staged,release[1])==saved['digest'],'Old candidate changed')
                check_handles([staged])
                shutil.rmtree(staged)
            receipt.unlink()
            if not any(directory.iterdir()):
                directory.rmdir()
            continue
        failed=re.fullmatch(r'(\d+\.\d+\.\d+)\.failed\.json',directory.name)
        if failed and tuple(map(int,failed[1].split('.'))) <= tuple(map(int,version.split('.'))):
            record=read(directory)
            if record.get('format')=='orca-custom-build-v1' and record.get('version')==failed[1]:
                directory.unlink()
        if not re.fullmatch(r'\d+\.\d+\.\d+',directory.name):
            continue
        if tuple(map(int,directory.name.split('.')))>tuple(map(int,version.split('.'))):
            continue
        receipt=directory/'.orca-candidate.json'
        if not exists(receipt):
            continue
        owned(directory)
        saved=read(receipt)
        pin=root/(directory.name+'.sha')
        regular(pin)
        require(saved['version']==directory.name and saved['commit']==pin.read_text(),'Candidate pin changed')
        staged=directory/APP
        if exists(staged):
            require(bundle(staged,directory.name)==saved['digest'],'Old candidate changed')
            check_handles([staged])
            shutil.rmtree(staged)
        receipt.unlink()
        if not any(directory.iterdir()):
            directory.rmdir()


def started_after_receipt(pid, trial):
    # ps lstart has second precision. An ambiguous same-second match stays protected.
    started = int(process_identity(pid).split(':')[-1])
    return started > regular(trial).st_birthtime * 1000


def forget_ready(root,record):
    # A cache pointer cannot veto a verified install or a completed rollback.
    path = root/'ready.json'
    try:
        if exists(path) and read(path).get('digest')==record['digest']:
            path.unlink()
    except (Blocked,OSError,ValueError,AttributeError):
        return


def commit(home, root, app, roots, token, pid, supported):
    record = read(root/'active.json')
    require(transaction(record) == token and record['phase'] in ('trial', 'committed') and
            read(root/(token+'.trial')) == pid and read(root/(token+'.healthy')) == pid and command('/bin/ps','-p',str(pid),'-o','comm=') == str(app/EXE)
            and bundle(app, record['version']) == record['digest'], "Trial identity changed")
    if 'migration' in record:
        trial_identity = process_snapshot(pid)
    check_cli(home, app, record['version'])
    require(len(supported)==3 and all(type(v) is int and v>0 for v in supported), 'Missing database compatibility')
    check_databases(roots['data'], root, supported)
    require(alive(pid), 'Trial has exited')
    verify_pair(root/('pair-'+token),record)
    require(alive(pid) and not started_after_receipt(pid,root/(token+'.trial')) and
            command('/bin/ps','-p',str(pid),'-o','comm=') == str(app/EXE), 'Trial has exited')
    if 'migration' in record:
        _, started, executable = trial_identity
        require(process_snapshot(pid) == trial_identity and executable == app/EXE and
                started[0]+started[1]/1e6 <= regular(root/(token+'.trial')).st_birthtime,
                'Migration trial changed')
        record.update(trialPid=pid, trialStart=list(started))
    pending(root, record, 'committed')
    cleanup_failed = False
    try:
        publish_pair(root,record)
    except Exception:
        # A changed or busy older backup must not keep a healthy installation locked.
        if not exists(root/'last.json') or read(root/'last.json')['id'] != token:
            raise
        cleanup_failed = True
    try:
        clean_candidates(root,record['version'],record.get('release',{}).get('serial',0))
    except Exception:
        cleanup_failed = True
    if cleanup_failed:
        save(root/'failure.json', 'Updated successfully. Some older recovery files are busy or changed and were kept.')
    forget_ready(root,record)
    (root/'active.json').unlink()
    sync(root)
    for suffix in ('.trial', '.healthy'):
        (root/(token+suffix)).unlink(missing_ok=True)


def recover(root, app, roots, recovery_parent=None):
    data = roots['data']
    record = read(root/'active.json')
    token = transaction(record)
    if record['phase'] in ('backup', 'swapping'):
        undo_unlaunched(root, app, record, roots, True, recovery_parent)
        return
    require(record['phase'] in ('trial', 'committed') and bundle(app, record['version']) == record['digest'],
            'Unable to verify the new application')
    trial = root/(token+'.trial')
    receipt = lock_identity(regular(trial)) if exists(trial) else None
    if receipt:
        pid = read(trial)
        require(writer_exited(pid,trial,app), 'A trial is already running')
    check_participants(data/'.profile-state-access')
    no_writers(roots,app,recovery_parent)
    release_maintenance(data,record,True)
    if receipt:
        require(lock_identity(regular(trial)) == receipt and read(trial) == pid, 'Trial receipt changed')
        trial.unlink()
    else:
        require(not exists(trial), 'A trial is already running')
    (root/(token+'.healthy')).unlink(missing_ok=True)
    return token


def ensure_recovery(root, script):
    # The launcher contains the verified old installer and survives a broken new app.
    code = base64.b64encode(zlib.compress(script.read_bytes(),9)).decode()
    path = root/('Orca Custom Recovery '+digest(script)[:12]+'.app')
    if exists(path):
        owned(path)
        require(code in command('/usr/bin/osadecompile',path), 'Recovery launcher changed')
        return path
    source = f"""
display dialog "请先退出 Orca 和所有终端。恢复会切回升级前的应用与数据，当前工作将另存到更新目录。若尚未试启，只撤销未完成的切换。" buttons {{"取消", "恢复升级前版本"}} default button "取消" cancel button "取消" with icon caution
try
    with timeout of 3600 seconds
        do shell script "/usr/bin/python3 -IB -c 'import base64,zlib;exec(zlib.decompress(base64.b64decode(\\"{code}\\")))' restore"
    end timeout
on error reason number n
    if reason ends with ": busy" then
        display alert "Orca 仍在使用中" message "请先保存工作，在 Orca 内结束代理会话并关闭所有终端，再完全退出 Orca 和 Orca Custom，重新打开恢复工具。若无法进入应用，恢复工具无法代为关闭会话。请保留更新目录和备份，不要手动移动或删除文件，联系维护人员协助。"
    else if n is -1712 then
        display alert "恢复仍可能在运行" message "请勿手动移动文件。稍后再打开同一恢复工具检查状态。"
    else
        display alert "恢复未完成" message ("请退出所有 Orca 实例并关闭终端，检查剩余空间。保留更新目录和备份，使用同一工具重试。" & return & paragraph -1 of reason)
    end if
end try
"""
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        staged = Path(tmp)/path.name
        subprocess.run(['/usr/bin/osacompile','-o',staged,'-'],input=source.encode(),check=True,timeout=45)
        require(code in command('/usr/bin/osadecompile',staged), 'Recovery launcher did not compile')
        require(SYSTEM.renamex_np(os.fsencode(staged),os.fsencode(path),4)==0,'Recovery destination occupied')
        sync(root)
    return path


def cancel_preparation(root,app,roots,recovering=True):
    journal, active = root/'restore-prepare.json', root/'active.json'
    if not exists(journal):
        return
    proof = read(journal)
    token = transaction(proof)
    prior = None
    if 'priorActive' in proof:
        # Only the lock changes during preparation. Reconstruct the original trial without duplicating its inventory.
        original_lock = proof.pop('priorActive')
        require(proof['phase'] in ('trial','committed') and isinstance(original_lock,dict)
                and set(original_lock)<={'maintenance'},'Invalid prior recovery state')
        prior = {k:v for k,v in proof.items() if k not in ('maintenance','restoreLock','restoreIds','savedWork')}
        prior.update(original_lock)
    else:
        require(read(root/'last.json')['id']==token and proof['phase']=='committed',
                'Recovery preparation changed')
    current = dict(read(active)) if exists(active) else None
    if 'savedWork' in proof:
        nonce = proof['savedWork']
        require(str(uuid.UUID(nonce))==nonce,'Invalid preparation directory')
        saved = root/('saved-work-'+nonce)
        ids = proof['restoreIds']
    if current != prior:
        require(current is not None and current==dict(proof,phase='restoring') and 'savedWork' in proof,
                'Another transaction owns recovery')
        live = {APP:app,**roots}
        rows = {name:[owned(path).st_ino,owned(saved/name).st_ino] for name,path in live.items()}
        require(all(row in (ids[name],ids[name][::-1]) for name,row in rows.items()),'Recovery target changed')
        if rows[APP]==ids[APP][::-1]:
            # The first exchange committed. Leave both barriers to the resume path.
            journal.unlink()
            sync(root)
            return
        require(rows==ids,'Unexpected recovery exchange order')
    require(owned(app).st_ino==proof['nextInode'],'Installation changed during preparation')
    release_maintenance(roots['data'],proof,recovering)
    if current != prior:
        require(read(active)==current,'Recovery journal changed')
        if prior is None:
            active.unlink()
        else:
            save(active,prior)
    journal.unlink()
    sync(root)
    if proof.get('savedWork'):
        # Before any exchange this contains only clones. Never discard unexpected data or changed identities.
        if exists(saved):
            owned(saved)
            require(all(owned(path).st_ino==ids[name][0] for name,path in {APP:app,**roots}.items()),
                    'Data roots changed during preparation')
            if (set(p.name for p in saved.iterdir())==set(ids) and
                    all(owned(saved/k).st_ino==v[1] for k,v in ids.items()) and
                    bundle(saved/APP,proof['previous'])==proof['old'] and
                    manifest({k:saved/k for k in roots},live=True)==proof['contents']):
                check_handles([saved],writers=True)
                release_maintenance(saved/'data',dict(proof,maintenance=proof['restoreLock']),recovering)
                require(manifest({k:saved/k for k in roots})==proof['contents'],'Preparation clone changed')
                shutil.rmtree(saved)


def restore(root,app,roots):
    cancel_preparation(root,app,roots)
    try:
        restore_pair(root,app,roots)
    finally:
        cancel_preparation(root,app,roots,False)


def restore_pair(root,app,roots):
    active = root/'active.json'
    last = root/'last.json'
    prior_active = dict(read(active)) if exists(active) else None
    record = prior_active.copy() if prior_active is not None else read(last)
    token = transaction(record)
    if record['phase'] in ('backup','swapping'):
        # Switching cannot begin until the old daemon has retired.
        if record['phase']=='backup':
            daemons(roots['data'],app,record['previous'],True)
        return recover(root,app,roots)
    require('release' in record and record['phase'] in ('trial','committed','restoring','restored'),
            'Unsupported recovery record')
    pair = root/('pair-'+token)
    verify_pair(pair,record)
    # During resume the application may already be old while the live data still belongs to the new daemon.
    version = record['version']
    if record['phase'] in ('restoring','restored') and owned(roots['data']).st_ino==record['restoreIds']['data'][1]:
        version = record['previous']
    daemons(roots['data'],app,version,True)
    no_writers(roots,app)
    check_handles([pair],writers=True)
    check_participants(roots['data']/'.profile-state-access')
    check_databases(pair/'data',root)
    live = {APP:app,'dot-orca':roots['dot-orca'],'data':roots['data']}
    resumed = record['phase'] in ('restoring','restored')
    if not resumed:
        require(owned(app).st_ino == record['nextInode'],'Current installation changed')
        release_maintenance(roots['data'],record,True)
        space(root)
        journal = root/'restore-prepare.json'
        if prior_active is not None:
            require(not {'priorActive','restoreLock','restoreIds','savedWork'}.intersection(record),
                    'Unexpected active recovery state')
            record['priorActive'] = {'maintenance':record['maintenance']} if 'maintenance' in record else {}
        with maintenance(roots['data'],root,record,journal):
            no_writers(roots,app)
            with tempfile.TemporaryDirectory(dir=root) as tmp:
                staged = Path(tmp)
                for name in live:
                    clone(pair/name,staged/name)
                require(bundle(staged/APP,record['previous'])==record['old'] and
                        manifest({k:staged/k for k in roots})==record['contents'],'Invalid rollback clone')
                # Both data trees must carry a barrier through the atomic exchange.
                lock = Path('.profile-state-access/maintenance')
                clone(roots['data']/lock,staged/'data'/lock)
                record['restoreLock'] = dict(record['maintenance'],directory=lock_identity(owned(staged/'data'/lock)))
                record['restoreIds'] = {k:[owned(v).st_ino,owned(staged/k).st_ino] for k,v in live.items()}
                check_handles([staged],writers=True)
                no_writers(roots,app)
                nonce = str(uuid.uuid4())
                saved = root/('saved-work-'+nonce)
                record['savedWork'] = nonce
                save(journal,record)
                record.pop('priorActive',None)
                require(SYSTEM.renamex_np(os.fsencode(staged),os.fsencode(saved),4)==0,'Preserved work already exists')
                sync(root)
                require((dict(read(active)) if exists(active) else None)==prior_active,'Recovery transaction changed')
                pending(root,record,'restoring')
    require(str(uuid.UUID(record['savedWork']))==record['savedWork'],'Invalid recovery directory')
    saved = root/('saved-work-'+record['savedWork'])
    owned(saved)
    if record['phase']=='restoring':
        rows = {}
        for name,path in live.items():
            ids = record['restoreIds'][name]
            current = [owned(path).st_ino,owned(saved/name).st_ino]
            require(current in (ids,ids[::-1]),'Recovery target changed')
            rows[name] = current==ids
        restored = {k:saved/k if rows[k] else v for k,v in live.items()}
        for data,proof in [(restored['data'],record['restoreLock']),
                           (roots['data'] if rows['data'] else saved/'data',record['maintenance'])]:
            require(release_maintenance(data,dict(record,maintenance=proof),resumed,True)==data/'.profile-state-access/maintenance',
                    'Missing recovery barrier')
        require(bundle(restored[APP],record['previous'])==record['old'] and
                manifest({k:restored[k] for k in roots},live=True)==record['contents'],'Recovery clone changed')
        check_handles([saved],writers=True)
        no_writers(roots,app)
        for name,path in live.items():
            if rows[name]:
                exchange(path,saved/name)
                if name==APP and exists(root/'restore-prepare.json'):
                    (root/'restore-prepare.json').unlink()
                    sync(root)
        pending(root,record,'restored')
    require(bundle(app,record['previous'])==record['old'] and manifest(roots,live=True)==record['contents'],
            'Restored files changed')
    release_maintenance(saved/'data',record,resumed)
    release_maintenance(roots['data'],dict(record,maintenance=record['restoreLock']),resumed)
    if exists(last) and read(last)['id']!=token:
        prior = read(last)
        queue = prior.setdefault('retire',[])
        if isinstance(queue,dict):
            queue = prior['retire'] = [queue]
        if not any(item['id']==token for item in queue):
            queue.append(record)
            require(len(json.dumps(prior))<65536,'Recovery queue full')
            save(last,prior)
    elif not exists(last):
        save(last,record)
    save(saved/'recovery.json',record)
    save(root/(candidate_id(record)+'.failed.json'),
         dict(format='orca-custom-build-v1',version=candidate_id(record),digest=record['digest']))
    forget_ready(root,record)
    active.unlink()
    sync(root)


def check_zip(path):
    with zipfile.ZipFile(path) as archive:
        names, links, total = set(), set(), 0
        for item in archive.infolist():
            name = item.filename.removesuffix('/')
            canonical = unicodedata.normalize('NFD',name).casefold()
            total += item.file_size
            require(total <= 8*1024**3 and item.orig_filename==item.filename and
                    name.split('/')[0]==APP and not set(name.split('/')).intersection({'','.','..'}) and
                    ':' not in name and chr(92) not in name and canonical not in names,
                    'Unsafe release ZIP path')
            names.add(canonical)
            kind = stat.S_IFMT(item.external_attr>>16)
            require(kind in (0,stat.S_IFREG,stat.S_IFDIR,stat.S_IFLNK),'Unexpected ZIP entry')
            if kind==stat.S_IFLNK:
                require(item.file_size<4096,'Invalid ZIP link')
                target = archive.read(item).decode()
                require(target and not target.startswith('/') and chr(0) not in target and
                        os.path.normpath(os.path.join(os.path.dirname(name),target)).startswith(APP+'/'),
                        'External ZIP link')
                links.add(canonical)
        require(names and all(not any(str(p) in links for p in Path(name).parents) for name in names),
                'ZIP entry under symlink')


@contextlib.contextmanager
def build_lock(root):
    path = root/'build-lock.sqlite'
    identity = regular(path).st_ino
    with contextlib.closing(sqlite3.connect(path.as_uri()+'?mode=rw',timeout=0,uri=True)) as build:
        require(regular(path).st_ino==identity,'Build lock replaced')
        build.execute('BEGIN EXCLUSIVE')
        yield


def main():
    os.umask(0o077)
    if sys.argv[1] == 'check-zip':
        return check_zip(Path(sys.argv[2]))
    if sys.argv[1] == 'verify':
        print(bundle(Path(sys.argv[2]), sys.argv[3]))
        return
    home = Path(pwd.getpwuid(os.getuid()).pw_dir)
    parent = home / 'DevTools/apps/orca-custom'
    root = parent/'updates.noindex'
    app = parent/'current'/APP
    roots = {'data': home/'Library/Application Support/orca', 'dot-orca': home/'.orca'}
    require(sys.platform=='darwin' and os.uname().machine=='arm64' and owned(root).st_mode & 0o077 == 0,
            "Unsupported installation")
    mode = sys.argv[1]
    with os.fdopen(os.open(root/'install.lock', os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600), 'r+') as lock:
        require(regular(root/'install.lock').st_ino==os.fstat(lock.fileno()).st_ino,'Installer lock changed')
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if mode == 'cancel-preparation':
            return cancel_preparation(root,app,roots)
        if mode == 'restore':
            with build_lock(root):
                restore(root,app,roots)
            return requested(start(app))
        if mode == 'register-bootstrap':
            return register_bootstrap(root,*sys.argv[2:])
        if mode in ('recover','recover-dialog'):
            dialog = None
            if mode == 'recover-dialog':
                require(transaction(read(root/'active.json')) == sys.stdin.read(37) and
                        Path(__file__) == app/'Contents/Resources/orca-custom/install.py', 'Recovery dialog changed')
                dialog = os.getppid()
                dialog_snapshot(app,dialog)
            token = recover(root,app,roots,dialog)
            return requested(start(app, token))
        pid = int(sys.argv[2])
        if mode == 'probe':
            require(not exists(root/'active.json') and
                    command('/bin/ps','-p',str(pid),'-o','comm=')==str(app/EXE),'Desktop changed')
            version = plistlib.loads((app/'Contents/Info.plist').read_bytes())['CFBundleShortVersionString']
            return check_instances(app, pid, daemons(roots['data'], app, version, False))
        if mode == 'commit':
            return commit(home, root, app, roots, sys.argv[3],pid,json.loads(sys.argv[4]))
        token = Path(__file__).stem
        script = root/(token+'.py')
        require(mode=='install' and str(uuid.UUID(token)) == token and Path(__file__) == script and
                digest(script)==digest(app/'Contents/Resources/orca-custom/install.py'), 'Invalid installer')
        try:
            with build_lock(root):
                install(home, root, app, roots, token, pid, *sys.argv[3:])
        except Exception as error:
            message = str(error) if isinstance(error, Blocked) else 'Installation interrupted. Check space and retry.'
            if not exists(root/(token+'.ready')):
                save(root/(token+'.error'), message)
            if (exists(root/(token+'.ready')) and not alive(pid) and not exists(root/'active.json')
                    and quit_outcome(root,token,pid) in ('closed','failed')):
                save(root/'failure.json', message)
                current = plistlib.loads((app/'Contents/Info.plist').read_bytes())['CFBundleShortVersionString']
                bundle(app, current)
                requested(start(app))
            raise
        finally:
            for suffix in ('.py','.closed','.failed','.ready','.cancel'):
                (root/(token+suffix)).unlink(missing_ok=True)


if __name__ == '__main__':
    main()
