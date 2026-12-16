"""Run on Apple Silicon with python3 -IB. Never use the desktop, real HOME or a live database."""
import contextlib
import errno
from types import SimpleNamespace
import json
import os
import plistlib
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import uuid
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).parent.resolve()))
import install as s

verify_signer = s.verify_signer


def must_block(action):
    try:
        action()
    except s.Blocked:
        return
    raise AssertionError('Unsafe operation succeeded')


def package(app, version, exe, prior=False, r1=False):
    contents = app/'Contents'
    extra = contents/'Resources/orca-custom'
    extra.mkdir(parents=True)
    (contents/'MacOS').mkdir()
    (contents/'Resources/bin').mkdir()
    shutil.copy2(exe, app/s.EXE)
    (app/s.CLI).write_text('#!/bin/sh\necho ' + version + '\n')
    (app/s.CLI).chmod(0o700)
    for name in ['snapshot.json', 'install.py', 'policy.mjs', 'update.mjs']:
        (extra/name).write_text(('r1-' if r1 else 'stable-') + name)
    if not prior and not r1:
        serial = int(version.split('.')[-1])
        s.save(extra/'release.json',dict(version=version,serial=serial,repository='example/custom',private=True,
                                        protocol=1,base='a'*40,commit='b'*40,snapshot='a'*64,key='fixture'))
    if prior:
        for name in ['install.py', 'policy.mjs']:
            (extra/name).unlink()
    for path, suffix, name in (
        ('Helpers/Orca Agents.app', '', 'Orca Agents'),
        ('Resources/Orca Computer Use.app', '.computer-use', 'orca-computer-use-macos'),
        ('Resources/Orca Menu Bar.app', '.menu-bar', 'orca-menu-bar'),
    ):
        helper = contents/path
        (helper/'Contents/MacOS').mkdir(parents=True)
        shutil.copy2(exe, helper/'Contents/MacOS'/name)
        info = dict(CFBundleIdentifier='com.orca-custom.app'+suffix, CFBundleExecutable=name,
                    CFBundleName='Orca Custom Computer Use',CFBundleDisplayName='Orca Custom Computer Use')
        (helper/'Contents/Info.plist').write_bytes(plistlib.dumps(info))
        s.command('/usr/bin/codesign','-fs','-', '--timestamp=none', helper)
    (contents/'Resources/app.asar').write_text(version)
    info = dict(CFBundleIdentifier='com.orca-custom.app', CFBundlePackageType='APPL',
                CFBundleExecutable='Orca Custom', CFBundleShortVersionString=version,
                ElectronAsarIntegrity={'Resources/app.asar':dict(algorithm='SHA256',hash='a'*64)},
                CFBundleURLTypes=[dict(CFBundleURLSchemes=['orca-custom'])])
    (contents/'Info.plist').write_bytes(plistlib.dumps(info))
    s.command('/usr/bin/codesign','-fs','-', '--timestamp=none', app)
    if prior:
        files = ['MacOS/Orca Custom','Info.plist','Resources/app.asar','Resources/orca-custom/snapshot.json',
                 'Resources/orca-custom/update.mjs','_CodeSignature/CodeResources']
        return s.hashlib.sha256(''.join(s.digest(contents/f) for f in files).encode()).hexdigest()
    return s.bundle(app,version)


def live_schema(conn,db):
    version, table = {
        'profile-state.db': (3, 'profile_state_documents(domain text)'),
        'agent-session-domain.db': (2, 'agent_session_records(session_id text)'),
        'orchestration.db': (56, 'runs(id text)')
    }[db.name]
    conn.execute('create table if not exists '+table)
    conn.execute('PRAGMA user_version='+str(version))


def interrupt_maintenance(data,root,record):
    child = subprocess.Popen([sys.executable,'-IB','-c',"""
import sys,signal,json
from pathlib import Path
sys.path.insert(0,sys.argv[1])
import install as s
with s.maintenance(Path(sys.argv[2]),Path(sys.argv[3]),json.loads(sys.argv[4])):
    print('locked',flush=True)
    signal.pause()
""",str(Path(__file__).resolve().parent),str(data),str(root),json.dumps(record)],stdout=subprocess.PIPE)
    try:
        assert child.stdout.readline()==b'locked\n'
        proof=s.read(root/'active.json')
        assert proof['maintenance']['owner']['pid']==child.pid
        must_block(lambda:s.release_maintenance(data,proof,True))
    finally:
        child.kill()
        assert child.wait(timeout=5)==-9
    return proof


def check_quit_failure(home):
    parent = home/'DevTools/apps/orca-custom'
    root = parent/'updates.noindex'
    root.mkdir(parents=True, mode=0o700)
    (root/'build-lock.sqlite').touch()
    app = parent/'current'/s.APP
    original = app/'Contents/Resources/orca-custom/install.py'
    original.parent.mkdir(parents=True)
    original.write_bytes(b'installer')
    (app/'Contents/Info.plist').write_bytes(plistlib.dumps(dict(CFBundleShortVersionString='1.4.310')))
    for case in ('cancel','unfinished','wrong-pid','bad-ready','stale','corrupt','both','cancel-failed','active','alive','failed','backup'):
        token = str(uuid.uuid4())
        script = root/(token+'.py')
        shutil.copyfile(original,script)
        s.save(root/(token+'.ready'),43 if case=='bad-ready' else 42)
        if case in ('cancel','wrong-pid','backup','both'):
            s.save(root/(token+'.closed'),43 if case=='wrong-pid' else 42)
        if case in ('failed','stale','bad-ready','both','cancel-failed','active','alive'):
            s.save(root/(token+'.failed'),43 if case=='stale' else 42)
        if case=='corrupt':
            (root/(token+'.failed')).write_bytes(b'4x')
        if case in ('cancel','cancel-failed'):
            s.save(root/(token+'.cancel'),42)
        if case=='active':
            s.save(root/'active.json',{})
        expected = 'closed' if case=='backup' else 'failed' if case in ('failed','active','alive') else None
        assert s.quit_outcome(root,token,42)==expected
        with contextlib.ExitStack() as stack:
            stack.enter_context(patch.object(s.pwd,'getpwuid',return_value=SimpleNamespace(pw_dir=str(home))))
            stack.enter_context(patch.object(sys,'argv',['install.py','install','42','version','digest']))
            stack.enter_context(patch.object(s,'__file__',str(script)))
            error = 'clone failed' if case=='backup' else 'shutdown failed'
            stack.enter_context(patch.object(s,'install',side_effect=s.Blocked(error)))
            stack.enter_context(patch.object(s,'alive',return_value=case=='alive'))
            stack.enter_context(patch.object(s,'bundle'))
            launch = stack.enter_context(patch.object(s,'start'))
            launch.return_value.wait.return_value = 0
            must_block(s.main)
            restart = case in ('backup','failed')
            assert launch.call_count == int(restart)
            if restart:
                assert launch.call_args.args==(app,) and s.read(root/'failure.json')==error
                (root/'failure.json').unlink()
            else:
                assert not (root/'failure.json').exists()
            (root/'active.json').unlink(missing_ok=True)
            assert not list(root.glob(token+'.*'))
    print('PASS main: failed cleanup and failed backup relaunch old app; cancelled, conflicting, corrupt, active or live cannot relaunch')


def run(home):
    check_quit_failure(home/'quit')
    exe = home/'empty'
    subprocess.run(['/usr/bin/clang','-arch','arm64','-x','c','-','-o',str(exe)],
                   input=b'int main(void) {return 0;}',check=True)
    app = home/'current'/s.APP
    root = home/'updates.noindex'
    root.mkdir(mode=0o700)
    data = home/'data'
    dot = home/'dot-orca'
    roots = {'data':data,'dot-orca':dot}
    (data/'profiles/p').mkdir(parents=True)
    (data/'.profile-state-access/participants').mkdir(parents=True)
    (data/'custom-updates/build-home').mkdir(parents=True)
    (data/'custom-updates/keep').write_text('personal')
    (data/'custom-updates/build-home/cache').write_text('managed')
    (home/'.local/bin').mkdir(parents=True)
    (home/'.local/bin/orca').symlink_to(app/s.CLI)
    (data/'custom.css').write_text('theme')
    dot.mkdir()
    (dot/'terminal-history').write_text('private')
    (dot/'link').symlink_to('terminal-history')
    s.save(data/'orca-profile-index.json',dict(activeProfileId='p'))
    for db in s.databases(data):
        with contextlib.closing(sqlite3.connect(db)) as conn:
            assert conn.execute('PRAGMA journal_mode=WAL').fetchone()==('wal',)
            conn.execute('create table events(id integer primary key)')
            live_schema(conn,db)
            conn.commit()
            assert conn.execute('PRAGMA wal_checkpoint(TRUNCATE)').fetchone()==(0,0,0)
        for ext in ('-wal','-shm'):
            db.with_name(db.name+ext).unlink(missing_ok=True)
    before=s.manifest(roots)
    s.check_databases(data,root)
    s.check_databases(data,root,[3,2,56])
    assert s.manifest(roots)==before
    print('PASS clean WAL without sidecars verified offline and at trial, sources unchanged')
    current = package(app, '1.4.310', exe, r1=True)
    with patch.object(s,'verify_signer',verify_signer):
        for legacy in (False, True):
            try:
                s.bundle(app,'1.4.310',legacy)
            except subprocess.CalledProcessError as error:
                assert '-R' in error.cmd
            else:
                raise AssertionError('Unpinned ad hoc package accepted')
        with patch.object(s,'R1',current):
            assert s.bundle(app,'1.4.310',True)==current
            try:
                s.bundle(app,'1.4.310')
            except subprocess.CalledProcessError:
                pass
            else:
                raise AssertionError('Legacy migration pin allowed for a new candidate')
        probe=home/'forged'
        shutil.copy2(exe,probe)
        req='identifier "com.orca-custom.app" and certificate leaf = H"1a64886fc7e5e1f662dc5067290692d01303f009"'
        s.command('/usr/bin/codesign','-fs','-','--timestamp=none','--identifier','com.orca-custom.app',
                  '--requirements','=designated => '+req,probe)
        assert s.command('/usr/bin/codesign','-d','-r-',probe)=='designated => '+req
        try:
            s.verify_signer(probe,'com.orca-custom.app')
        except subprocess.CalledProcessError as error:
            assert '-R' in error.cmd and '='+req in error.cmd
        else:
            raise AssertionError('A forged designated requirement bypassed certificate validation')
        with patch.object(s,'command',return_value='designated => cdhash H"deadbeef"'):
            must_block(lambda:s.verify_signer(probe,'com.orca-custom.app'))
    print('PASS ad hoc, forged leaf, unstable requirement and bootstrap downgrade blocked')
    s.require_idle(2,dict(sessions=[],liveRelays=0,runningRelays=0))
    must_block(lambda:s.require_idle(2,dict(sessions=[1],liveRelays=0,runningRelays=0)))
    must_block(lambda:s.require_idle(2,dict(sessions=[],liveRelays=1,runningRelays=1)))
    lock_record = dict(id=str(uuid.uuid4()),version='1.4.310',format=s.MANAGED,phase='backup')
    with s.maintenance(data,root,lock_record):
        def concurrent():
            with s.maintenance(data,root,lock_record):
                pass
        must_block(concurrent)
    base=data/'.profile-state-access'
    lock=base/'maintenance'
    lock_record.pop('maintenance')
    proof=interrupt_maintenance(data,root,lock_record)
    owner=lock/(proof['id']+'.owner')
    release=lambda:s.release_maintenance(data,proof,True)
    with patch.object(s,'alive',side_effect=PermissionError()):
        try: release()
        except PermissionError: pass
        else: raise AssertionError('EPERM is not proof of exit')
    with patch.object(s,'machine_identity',return_value='different'):
        must_block(release)
    s.save(owner,{**proof['maintenance']['owner'],'pid':os.getpid()})
    must_block(release)
    assert owner.exists() and s.read(root/'active.json')==proof
    s.save(owner,proof['maintenance']['owner'])
    with patch.object(s,'alive',return_value=True),patch.object(s,'process_identity',return_value='darwin-utc-start-ms:1'):
        release()
    assert not lock.exists()
    proof=interrupt_maintenance(data,root,lock_record)
    staged=base/('.update-'+proof['id'])
    lock.rename(staged)
    (staged/owner.name).unlink()
    with patch.object(s,'machine_identity',return_value=s.machine_identity()), patch.object(s,'boot_identity',return_value='next'),patch.object(s,'command',return_value='sec = 9999999999'):
        release()
    assert not staged.exists()
    print('PASS real SIGKILL owner. Live, unknown, EPERM and foreign machine protected. Simulated PID reuse, reboot and interrupted release.')
    (root/'active.json').unlink()
    with patch.object(shutil, 'disk_usage',return_value=shutil._ntuple_diskusage(1024,1023,1)):
        must_block(lambda:s.space(root))
    with patch.object(s.SYSTEM, 'clonefile', return_value=-1):
        must_block(lambda:s.clone(dot/'terminal-history',dot/'copy'))
        assert not (dot/'copy').exists()
    with contextlib.closing(sqlite3.connect(data/'agent-session-domain.db')) as db:
        db.execute('PRAGMA journal_mode=WAL')
        db.execute('PRAGMA user_version=99')
        db.execute('insert into events values (1)')
        db.commit()
        with tempfile.TemporaryDirectory(dir=root) as stage:
            s.manifest(roots, Path(stage))
            assert (Path(stage)/'data/agent-session-domain.db-wal').is_file()
            (Path(stage)/'data/agent-session-domain.db-shm').unlink()
            before=s.manifest({'data':Path(stage)/'data'})
            s.check_databases(Path(stage)/'data',root)
            must_block(lambda:s.check_databases(Path(stage)/'data',root,[3,2,56]))
            assert s.manifest({'data':Path(stage)/'data'})==before
            print('PASS pending WAL schema detected without shm and no writes to the backup')
            with contextlib.closing(sqlite3.connect(Path(stage)/'data/agent-session-domain.db')) as copy:
                assert copy.execute('select id from events').fetchall()==[(1,)]
        db.execute('PRAGMA user_version=2')
        db.execute('BEGIN IMMEDIATE')
        db.execute('insert into events values (2)')
        s.check_databases(data,root,supported=[3,2,56])
        assert db.in_transaction
        db.rollback()
    path=data/'orchestration.db'
    path.chmod(0o400)
    must_block(lambda:s.check_databases(data,root,supported=[3,2,56]))
    path.chmod(0o600)
    print('PASS concurrent WAL writer undisturbed, read-only schema rejected')
    bootstrap=str(uuid.uuid4())
    prior=root/('pair-'+bootstrap)
    prior.mkdir(mode=0o700)
    s.PRE_INSTALL=package(prior/s.APP,'1.4.310',exe,prior=True)
    s.manifest(roots,prior)
    s.register_bootstrap(root,bootstrap,'1.4.310','1.4.310')
    assert prior.is_dir()
    print('PASS registered staged bootstrap pair')
    with patch.object(s,'command',return_value='p5\0n'+str(data/'orchestration.db')+'\0'):
        must_block(lambda:s.check_handles([data]))
    sample = f"4 1 {app/s.EXE}\n5 4 {app/s.EXE}\n6 1 {app/s.EXE}"
    with patch.object(s, 'command', return_value=sample):
        s.check_instances(app,4,{6})
        must_block(lambda:s.check_instances(app,4))
        must_block(lambda:s.check_instances(app))
    child=subprocess.Popen([sys.executable,'-IB','-c',
        "f=open('custom.css','rb');print('ok',flush=True);input();g=open('custom.css','ab');print('ok',flush=True);input()"],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE,cwd=data)
    try:
        for write in (False,True):
            assert child.stdout.readline()==b'ok\n'
            fields=s.command('/usr/sbin/lsof','-nP','-F0pfatn','-p',str(child.pid))
            assert str(data/'custom.css') in fields
            with patch.object(s,'command',return_value=fields):
                must_block(lambda:s.check_handles([data]))
                if write:
                    must_block(lambda:s.check_handles([data], writers=True))
                else:
                    s.check_handles([data], writers=True)
            child.stdin.write(b'go\n')
            child.stdin.flush()
    finally:
        child.stdin.close()
        child.wait(timeout=5)
    for field in ('f4\0ar\0tREG\0n'+str(data/'profile-state.db-wal'), 'ftxt\0tREG\0n'+str(app/s.EXE)):
        with patch.object(s,'command',return_value='p5\0'+field+'\0'):
            must_block(lambda:s.check_handles([data,app],writers=True))
    print('PASS real lsof scoped to isolated child: directory/read-only vs append. Synthetic database and executable handles blocked')
    child=subprocess.Popen([sys.executable,'-IB','-c','import time;time.sleep(0.1)'])
    s.wait_exit(child.pid, 5)
    assert child.wait()==0
    print('PASS synthetic writer detected and real kqueue process exit')
    print('PASS busy daemon, exclusive lock, insufficient space, no clone fallback, WAL recovery')
    attachment = data/'attachment'
    attachment.write_bytes(os.urandom(16*1024**2))
    before = shutil.disk_usage(home).free
    s.clone(attachment,home/'clone')
    after = shutil.disk_usage(home).free
    (home/'clone').write_bytes(b'changed')
    assert attachment.stat().st_size==16*1024**2
    print('APFS 16 MiB clone observed volume free delta bytes:', before-after,'(concurrent disk activity not isolated)')
    with patch.object(s.pwd,'getpwuid',return_value=SimpleNamespace(pw_dir=str(home),pw_name='test',pw_shell='/bin/sh')), \
            patch.object(s.subprocess,'Popen') as launch, patch.dict(os.environ,{'ELECTRON_RUN_AS_NODE':'1','ORCA_CUSTOM_TRIAL':'foreign'}):
        for token in ('probe',None):
            s.start(app,token)
            assert launch.call_args.args[0]==['/usr/bin/open','-n',str(app)]
            env=launch.call_args.kwargs['env']
            assert env.get('ORCA_CUSTOM_TRIAL')==token and 'ELECTRON_RUN_AS_NODE' not in env
    print('PASS simulated exact-path LaunchServices launch, trial credential isolated')
    original = s.command
    def command(*args):
        if args[0]=='/bin/ps':
            return str(app/s.EXE) if '-p' in args else str(os.getpid())+' 1 '+str(app/s.EXE)
        return original(*args)
    with patch.object(s,'command',command), patch.object(s,'wait_exit'), patch.object(s,'no_writers'), patch.object(s,'check_handles'), patch.object(s,'start') as launch:
        launch.return_value.wait.return_value = 0
        version = '1.4.310'
        staged = root/version/s.APP
        expected = package(staged, version, exe)
        token = str(uuid.uuid4())
        record = dict(format=s.MANAGED,id=token,previous=version,version=version,
                      old=current,digest=expected,oldInode=app.stat().st_ino,nextInode=staged.stat().st_ino)
        must_block(lambda:s.check_bundles(app,staged,record))
        record['bootstrap']=True
        s.R1=current
        def reject_old(path, identifier):
            if path.stat().st_ino==record['oldInode']:
                raise s.Blocked('Old signature outside bootstrap')
        with patch.object(s,'verify_signer',reject_old):
            must_block(lambda:s.check_bundles(app,staged,{**record,'old':'0'*64}))
            s.switch(home,root,app,roots,record)
            assert prior.exists() and s.read(root/'active.json')['phase']=='trial'
            s.save(root/(token+'.trial'),os.getpid())
            s.save(root/(token+'.healthy'),os.getpid())
            s.commit(home,root,app,roots,token,os.getpid(),[3,2,56])
            assert not prior.exists() and s.read(root/'last.json')['old']==current
            s.verify_pair(root/('pair-'+token),record)
        print('PASS pinned same-version bootstrap, full old digest, recovery retention until health commit')
        for i in (311,312):
            version = '1.4.'+str(i)
            target = version+'-r'+str(i)
            staged = root/target/s.APP
            expected = package(staged,version,exe)
            payload = json.dumps(dict(digest=expected))
            (root/('release-'+str(i)+'.sha')).write_text(s.hashlib.sha256(payload.encode()).hexdigest())
            saved = dict(version=target,digest=expected,envelope=dict(payload=payload))
            s.save(root/'ready.json',saved)
            s.save(staged.parent/'.orca-candidate.json',saved)
            if i==311:
                stale=root/'1.4.308'/s.APP
                stale_hash=package(stale,'1.4.308',exe)
                s.save(stale.parent/'.orca-candidate.json',dict(version='1.4.308',commit='x',digest=stale_hash))
                (root/'1.4.308.sha').write_text('x')
                (stale.parent/'mine').write_text('keep')
            (root/target/'personal').write_text('keep')
            def attempt(closed=True,failed=False):
                token=str(uuid.uuid4())
                if closed:
                    s.save(root/(token+'.closed'),os.getpid())
                if failed:
                    s.save(root/(token+'.failed'),os.getpid())
                with patch.object(s,'reverify',return_value=dict(phase='ready',version=target,digest=expected)):
                    s.install(home,root,app,roots,token,os.getpid(),target,expected)
                return token
            must_block(lambda:attempt(False))
            with patch.object(s,'switch',side_effect=AssertionError('failed quit must not switch')):
                must_block(lambda:attempt(False,True))
            with patch.object(s,'backup',side_effect=s.Blocked('clone failed')):
                must_block(attempt)
            assert not (root/'active.json').exists()
            if i==312:
                assert s.read(root/'last.json')['version']=='1.4.311'
            with patch.object(s,'exchange',side_effect=s.Blocked('before switch')):
                must_block(attempt)
            assert not (root/'active.json').exists()
            with patch.object(s,'start',side_effect=OSError(errno.EACCES, 'refused exec')):
                try:
                    attempt()
                except OSError as error:
                    assert error.errno==errno.EACCES
                else:
                    raise AssertionError('Expected launch refusal')
                assert not (root/'active.json').exists() and s.bundle(staged,version)==expected
            actual=s.exchange
            def interrupted(a,b):
                actual(a,b)
                raise KeyboardInterrupt()
            with patch.object(s,'exchange',interrupted):
                try:
                    attempt()
                except KeyboardInterrupt:
                    pass
            partial=s.read(root/'active.json')
            assert partial['phase']=='swapping'
            assert lock.exists()
            with patch.object(s,'owner_exited',return_value=True):
                s.recover(root,app,roots)
            assert not lock.exists()
            assert not (root/'active.json').exists() and s.bundle(staged,version)==expected
            if i==311:
                launch.return_value.wait.return_value=1
                must_block(attempt)
                token=s.read(root/'active.json')['id']
                launch.return_value.wait.return_value=0
            else:
                launch.return_value.wait.side_effect=subprocess.TimeoutExpired('open',30)
                try:
                    attempt()
                except subprocess.TimeoutExpired:
                    pass
                else:
                    raise AssertionError('Launch timeout ignored')
                launch.return_value.wait.side_effect=None
                token=s.read(root/'active.json')['id']
            assert s.read(root/'active.json')['phase']=='trial'
            pair=root/('pair-'+token)
            assert (pair/'data/custom-updates/keep').read_text()=='personal'
            assert not (pair/'data/custom-updates/build-home').exists()
            assert (pair/'dot-orca/link').is_symlink()
            assert s.digest(attachment)==s.digest(pair/'data/attachment')
            assert s.bundle(app,version)==expected
            active=s.read(root/'active.json')
            (data/'custom.css').write_text('edited'+version)
            must_block(lambda:s.undo_unlaunched(root,app,active,roots))
            trial = root/(token+'.trial')
            s.save(trial,os.getpid())
            must_block(lambda:s.recover(root,app,roots))
            trial.unlink()
            assert s.recover(root,app,roots)==token
            assert (data/'custom.css').read_text()=='edited'+version
            s.save(trial,os.getpid())
            s.save(root/(token+'.healthy'),os.getpid())
            if i==311:
                must_block(lambda:s.commit(home,root,app,roots,token,os.getpid(),[3,2,58]))
                with contextlib.closing(sqlite3.connect(data/'orchestration.db')) as migrated:
                    migrated.execute('PRAGMA user_version=58')
            with contextlib.closing(sqlite3.connect(data/'agent-session-domain.db')) as db:
                db.execute('PRAGMA user_version=99')
                must_block(lambda:s.commit(home,root,app,roots,token,os.getpid(),[3,2,58]))
                assert (root/'active.json').exists() and len(list(root.glob('pair-*')))==2
                db.execute('PRAGMA user_version=2')
            s.commit(home,root,app,roots,token,os.getpid(),[3,2,58])
            assert list(root.glob('pair-*'))==[pair]
            assert (root/target/'personal').read_text()=='keep'
            assert not (root/'active.json').exists()
            assert s.read(root/'last.json')['version']==version
            assert not stale.exists() and (stale.parent/'mine').read_text()=='keep'
            print('PASS',version,'simulated signed receipt, ad hoc codesign, clone, interrupted swap, write guard, future schema hold, retry and one pair')
        (app/'Contents/Resources/app.asar').write_text('tampered')
        try:
            s.bundle(app,version)
        except subprocess.CalledProcessError:
            pass
        else:
            raise AssertionError('Tampered bundle accepted')
    print('PASS signature tamper blocked. Desktop PID, quit, process scan and launch simulated.')


if __name__=='__main__':
    with tempfile.TemporaryDirectory() as temp:
        with patch.object(s,'verify_signer'), patch.dict(os.environ,{'HOME':temp,'TMPDIR':temp}):
            run(Path(temp).resolve())
