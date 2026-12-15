"""Detached Orca Custom installer. Only the fixed current bundle may own a trial."""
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
LEAF = "1a64886fc7e5e1f662dc5067290692d01303f009"
# update-v7-wal/release.json pins the pre-installer recovery copy and the full 310-r1 bundle.
PRE_INSTALL = "c445f7896c39acf1a89611ce1f843844e3b5fb952225b114fb5ab24875398c45"
R1 = "974b822ed7177fdb4fecb0977302304dc4b19d2abc246bda55b5fae3df3bb2b8"
SYSTEM = ctypes.CDLL(None, use_errno=True)
SYSTEM.clonefile.argtypes = SYSTEM.renamex_np.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]


class Blocked(Exception):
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


def save(path, record):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        tmp.write(json.dumps(record).encode())
        tmp.flush()
        os.fsync(tmp.fileno())
    os.replace(tmp.name, path)
    sync(path.parent)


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


def check_databases(data, scratch=None, supported=None):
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
        with contextlib.nullcontext() if live else tempfile.TemporaryDirectory(dir=scratch) as tmp:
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
                    ("pid", "startedAtMs", "entryPath", "launchNonce", "appVersion")),
                "daemon identity changed")
        if role == "control":
            control = channel
    sessions = rpc(control, dict(id="1", type="listSessions"))["payload"]
    require_idle(pid, sessions)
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


def check_instances(app, desktop=None, daemons=()):
    for line in command('/bin/ps', '-ww', '-axo', 'pid=,ppid=,comm=').splitlines():
        fields = line.strip().split(maxsplit=2)
        require(len(fields) == 3, "Cannot verify running applications")
        pid, parent, exe = int(fields[0]), int(fields[1]), Path(fields[2])
        if exe.name not in ('Orca', 'Orca Custom', 'orcad'):
            continue
        # Electron-as-Node children and authenticated idle daemons must be gone *after* quit.
        require(desktop and (pid in daemons or (exe == app/EXE and desktop in (pid, parent))),
                'busy')


def no_writers(roots, app):
    check_instances(app)
    for name in ('orcad.lock', 'orca-runtime.json'):
        lock = roots['data']/name
        if exists(lock):
            require(not alive(read(lock)['pid']), 'Desktop or service still active')
    check_handles([*roots.values(), app], writers=True)


def check_handles(directories, writers=False):
    paths = tuple(map(str, directories))
    prefixes = tuple(path+'/' for path in paths)
    fields = command('/usr/sbin/lsof', '-nP', '-F0pfatn', '-u', str(os.getuid()))
    require(fields.startswith('p'), "Could not verify open files")
    fd = access = kind = None
    for field in fields.split('\0'):
        field = field.lstrip('\n')
        if field.startswith(('p','f')):
            fd = field[1:] if field.startswith('f') else None
            access = kind = None
        elif field.startswith('a'):
            access = field[1:]
        elif field.startswith('t'):
            kind = field[1:]
        elif field.startswith('n') and (field[1:] in paths or field[1:].startswith(prefixes)):
            # Finder, Spotlight and inherited working directories are not file writers.
            # Mappings, executable text, database readers and unknown modes still block.
            if writers and kind == 'DIR' and access not in ('w','u'):
                continue
            if (writers and kind == 'REG' and fd and fd.isdecimal() and access == 'r'
                    and not re.search(r'\.(?:db|sqlite[0-9]*)(?:-|$)', field[1:], re.I)):
                continue
            raise Blocked("Orca data or application is still in use")


def wait_for_writers(roots, app):
    deadline = time.monotonic() + 30
    while True:
        try:
            no_writers(roots, app)
            return
        except Blocked:
            if time.monotonic() >= deadline:
                raise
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


def release_maintenance(data, record, recovering):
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
    require(not entries or (entries==[owner] and read(owner)==proof['owner']), 'Unknown maintenance owner')
    if recovering:
        require(owner_exited(proof['owner'], info), 'Maintenance owner is still active')
    if path == lock:
        require(SYSTEM.renamex_np(os.fsencode(lock),os.fsencode(staged),4)==0, 'Maintenance changed')
        sync(base)
    require(lock_identity(owned(staged))==proof['directory'], 'Maintenance was replaced')
    if entries:
        require(read(staged/owner.name)==proof['owner'], 'Maintenance owner changed')
        (staged/owner.name).unlink()
    staged.rmdir()
    sync(base)


@contextlib.contextmanager
def maintenance(data, root, record):
    token = transaction(record)
    base = data/'.profile-state-access'
    owned(base)
    lock = base/'maintenance'
    staged = base/('.update-'+token)
    require(not exists(lock), 'Profile maintenance already active')
    owner = dict(token=token,pid=os.getpid(),host=socket.gethostname(),platform='darwin',pidNamespace=None,
                 machineIdentity=machine_identity(),bootIdentity=boot_identity(),
                 processStartIdentity=process_identity(os.getpid()))
    staged.mkdir(mode=0o700)
    try:
        save(staged/(token+'.owner'),owner)
        record['maintenance']=dict(owner=owner,directory=lock_identity(owned(staged)))
        save(root/'active.json',record)
        require(SYSTEM.renamex_np(os.fsencode(staged),os.fsencode(lock),4)==0,'Profile maintenance already active')
        sync(base)
        for folder in (base/'participants').iterdir():
            owned(folder)
            for entry in folder.iterdir():
                require(not alive(read(entry)['pid']), 'Profile writer still active')
        yield
    finally:
        if record.get('maintenance'):
            release_maintenance(data,record,False)
        else:
            (staged/(token+'.owner')).unlink(missing_ok=True)
            staged.rmdir()


def transaction(record):
    token = record['id']
    require(str(uuid.UUID(token)) == token and re.fullmatch(r'\d+\.\d+\.\d+', record['version'])
            and record['format'] == MANAGED, "Invalid installer record")
    return token


def backup(pair, roots, record):
    pair.mkdir(mode=0o700)
    save(pair/'owner.json', dict(id=transaction(record), format=MANAGED))
    expected = manifest(roots, pair)
    copies = {name: pair/name for name in roots}
    require(manifest(copies) == expected, "Backup verification failed")
    check_databases(pair/'data', pair)
    require(manifest(roots,live=True) == expected, "Data changed during backup")
    record['contents'] = expected
    save(pair/'verified.json', record)


def verify_pair(pair, record):
    token = transaction(record)
    owned(pair)
    require(read(pair/'owner.json') == dict(id=token, format=MANAGED) and
            set(p.name for p in pair.iterdir()) == {'data', 'dot-orca', 'owner.json', 'verified.json', APP}
            and read(pair/'verified.json')['contents'] == record['contents']
            and manifest({'data':pair/'data', 'dot-orca':pair/'dot-orca'}) == record['contents']
            and bundle(pair/APP, record['previous'],record.get('bootstrap') is True) == record['old'], "Recovery copy changed; keeping it")


def register_bootstrap(root, token, previous, current):
    # Only a separately verified pair staged inside our private root can be adopted.
    pair=root/('pair-'+token)
    record=dict(format=MANAGED,id=token,previous=previous,version=current,bootstrap=True)
    transaction(record)
    require(not exists(root/'active.json') and not exists(root/'last.json') and
            re.fullmatch(r'\d+\.\d+\.\d+',previous) and owned(pair).st_mode & 0o077==0 and
            {p.name for p in pair.iterdir()} == {APP,'data','dot-orca'}, 'Invalid bootstrap pair')
    check_databases(pair/'data',pair)
    record['old']=bundle(pair/APP,previous,True)
    record['contents']=manifest({'data':pair/'data','dot-orca':pair/'dot-orca'})
    save(pair/'owner.json',dict(id=token,format=MANAGED))
    save(pair/'verified.json',record)
    publish_pair(root,record)


def publish_pair(root, record):
    pair = root / ('pair-' + transaction(record))
    last = root / 'last.json'
    old = read(last) if exists(last) else None
    if record.get('bootstrap'):
        verify_pair(pair,record)
    if old and old['id'] == record['id'] and old.get('retire'):
        record['retire']=old['retire']
    if old and old['id'] != record['id']:
        record['retire'] = {k:v for k,v in old.items() if k!='retire'}
    save(last, record)
    # Persist the previous owner before retiring it, including across power loss.
    if record.get('retire'):
        prior = record['retire']
        older = root / ('pair-' + transaction(prior))
        if exists(older):
            verify_pair(older, prior)
            check_handles([older])
            shutil.rmtree(older)
        record.pop('retire')
        save(last, record)
    require([p.name for p in root.glob('pair-*') if exists(p/'owner.json') and
             read(p/'owner.json').get('format') == MANAGED] == [pair.name], 'Check retained recovery copies')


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
    record['phase'] = phase
    save(root/'active.json', record)


def check_bundles(app, candidate, record):
    require(bundle(app, record['previous'], record.get('bootstrap') is True) == record['old'] and
            bundle(candidate, record['version']) == record['digest'], "Application or candidate changed")
    if record.get('bootstrap') is True:
        return  # The first-install tool pins both complete bundle fingerprints independently.
    for name in ('snapshot.json', 'install.py', 'update.mjs','policy.mjs'):
        path = 'Contents/Resources/orca-custom/' + name
        require(digest(app/path) == digest(candidate/path), "Customizations or installer changed")


def undo_unlaunched(root, app, record):
    token = transaction(record)
    pair = root/('pair-'+token)
    candidate = root/record['version']/APP
    require(record['phase'] in ('backup', 'swapping'), 'New version may have written data')
    if record['phase'] == 'swapping':
        if exists(pair/APP):
            require(not exists(candidate), "Candidate now occupied")
            os.rename(pair/APP, candidate)
        if app.stat().st_ino == record['nextInode'] and candidate.stat().st_ino == record['oldInode']:
            require(bundle(candidate, record['previous'], record.get('bootstrap') is True) == record['old'], "Old bundle changed")
            exchange(app, candidate)
    require(bundle(app, record['previous'], record.get('bootstrap') is True) == record['old'], "Cannot prove old bundle is active")
    if exists(pair):
        owned(pair)
        require((not any(pair.iterdir()) or read(pair/'owner.json') == dict(id=token, format=MANAGED)) and not exists(pair/APP),
                "Unrecognized partial backup")
        shutil.rmtree(pair)
    (root/'active.json').unlink()
    sync(root)


def install(home, root, app, roots, token, pid, version, expected):
    require(not exists(root/'active.json') and
            command('/bin/ps', '-p', str(pid), '-o', 'comm=') == str(app/EXE), 'Desktop changed')
    ready = read(root/'ready.json')
    require(ready['version'] == version and ready['digest'] == expected and
            re.fullmatch(r'\d+\.\d+\.\d+', version) and re.fullmatch('[a-f0-9]{40}', ready['commit']),
            'Candidate changed')
    pin = root/(version+'.sha')
    regular(pin)
    require(pin.read_text() == ready['commit'], 'Release pin changed')
    previous = plistlib.loads((app/'Contents/Info.plist').read_bytes())['CFBundleShortVersionString']
    require(tuple(map(int,version.split('.'))) > tuple(map(int,previous.split('.'))), 'Not an upgrade')
    candidate = root/version/APP
    data = roots['data']
    space(root)
    require(all(owned(p).st_dev == root.stat().st_dev for p in [app,candidate,*roots.values()]),
            'An APFS volume shared by the app and both data roots is required')
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        clone(root/'ready.json', Path(tmp)/'test')
    check_cli(home, app)
    record = dict(format=MANAGED, id=token, previous=previous, old=bundle(app, previous),
                  version=version, digest=expected, oldInode=app.stat().st_ino,
                  nextInode=candidate.stat().st_ino)
    check_bundles(app, candidate, record)
    check_instances(app, pid, daemons(data, app, previous, False))
    save(root/(token+'.ready'), pid)
    cancel = root/(token+'.cancel')
    wait_exit(pid, 240, cancel)
    require(not exists(cancel) and exists(root/(token+'.closed')) and read(root/(token+'.closed')) == pid, 'Quit did not finish cleanly')
    switch(home, root, app, roots, record)


def switch(home, root, app, roots, record):
    token = transaction(record)
    version, previous, expected = record['version'], record['previous'], record['digest']
    candidate, pair, data = root/version/APP, root/('pair-'+token), roots['data']
    pending(root, record, 'backup')
    try:
        daemons(data, app, previous, True)
        wait_for_writers(roots, app)
        with maintenance(data, root, record):
            no_writers(roots, app)
            space(root)
            backup(pair, roots, record)
            check_cli(home, app)
            check_bundles(app, candidate, record)
            no_writers(roots, app)
            space(root)
            pending(root, record, 'swapping')
            exchange(app, candidate)
            require(bundle(app, version) == expected and bundle(candidate, previous, record.get('bootstrap') is True) == record['old'],
                    'Post-swap verification failed')
            os.rename(candidate, pair/APP)
            sync(pair)
            sync(candidate.parent)
            check_cli(home, app)
            no_writers(roots, app)
        pending(root, record, 'trial')
        try:
            child = start(app, token)
        except OSError as error:
            # Only exec refusal, never an exit code, timeout or missing health receipt, proves no launch.
            if (error.errno in (errno.ENOENT, errno.ENOEXEC, errno.EACCES, errno.EPERM)
                    and not exists(root/(token+'.trial'))):
                no_writers(roots, app)
                pending(root, record, 'swapping')
            raise
        requested(child)
    except Exception:
        if record['phase'] != 'trial':
            if record.get('maintenance'):
                require(not exists(data/'.profile-state-access/maintenance') and
                        not exists(data/'.profile-state-access'/('.update-'+token)), 'Keep recovery journal for maintenance')
            undo_unlaunched(root, app, record)
        raise


def clean_candidates(root, version):
    for directory in root.iterdir():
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


def commit(home, root, app, roots, token, pid, supported):
    record = read(root/'active.json')
    require(transaction(record) == token and record['phase'] in ('trial', 'committed') and
            read(root/(token+'.trial')) == pid and read(root/(token+'.healthy')) == pid and command('/bin/ps','-p',str(pid),'-o','comm=') == str(app/EXE)
            and bundle(app, record['version']) == record['digest'], "Trial identity changed")
    check_cli(home, app, record['version'])
    require(len(supported)==3 and all(type(v) is int and v>0 for v in supported), 'Missing database compatibility')
    check_databases(roots['data'], root, supported)
    require(alive(pid), 'Trial has exited')
    verify_pair(root/('pair-'+token),record)
    require(alive(pid), 'Trial has exited')
    pending(root, record, 'committed')
    try:
        publish_pair(root,record)
        clean_candidates(root,record['version'])
    except Exception:
        # A changed or busy older backup must not keep a healthy installation locked.
        if not exists(root/'last.json') or read(root/'last.json')['id'] != token:
            raise
        save(root/'failure.json', 'Updated successfully. Some older recovery files are busy or changed and were kept.')
    if exists(root/'ready.json') and read(root/'ready.json')['digest'] == record['digest']:
        (root/'ready.json').unlink()
    (root/'active.json').unlink()
    sync(root)
    for suffix in ('.trial', '.healthy'):
        (root/(token+suffix)).unlink(missing_ok=True)


def recover(root, app, data):
    record = read(root/'active.json')
    token = transaction(record)
    if record['phase'] in ('backup', 'swapping'):
        release_maintenance(data,record,True)
        undo_unlaunched(root, app, record)
        return
    require(record['phase'] in ('trial', 'committed') and bundle(app, record['version']) == record['digest'],
            'Unable to verify the new application')
    trial = root/(token+'.trial')
    if exists(trial):
        require(not alive(read(trial)), 'A trial is already running')
        trial.unlink()
    (root/(token+'.healthy')).unlink(missing_ok=True)
    return token


def main():
    os.umask(0o077)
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
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if mode == 'register-bootstrap':
            return register_bootstrap(root,*sys.argv[2:])
        if mode == 'recover':
            token = recover(root,app,roots['data'])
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
            regular(root/'build-lock.sqlite')
            with contextlib.closing(sqlite3.connect(root/'build-lock.sqlite', timeout=0)) as build:
                build.execute('BEGIN EXCLUSIVE')
                install(home, root, app, roots, token, pid, *sys.argv[3:])
        except Exception as error:
            message = str(error) if isinstance(error, Blocked) else 'Installation interrupted. Check space and retry.'
            if not exists(root/(token+'.ready')):
                save(root/(token+'.error'), message)
            if exists(root/(token+'.ready')) and not alive(pid) and not exists(root/'active.json'):
                save(root/'failure.json', message)
                current = plistlib.loads((app/'Contents/Info.plist').read_bytes())['CFBundleShortVersionString']
                bundle(app, current)
                requested(start(app))
            raise
        finally:
            for suffix in ('.py','.closed','.ready','.cancel'):
                (root/(token+suffix)).unlink(missing_ok=True)


if __name__ == '__main__':
    main()
