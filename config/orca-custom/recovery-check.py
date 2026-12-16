"""Offline macOS regression checks. python3 -IB recovery-check.py. No app, signer or host processes."""
import errno
import json
import os
import shutil
import subprocess
import sqlite3
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
import unittest
import uuid
from contextlib import ExitStack, closing
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import install as s


class Crash(BaseException):
    pass


class Recovery(unittest.TestCase):
    def setUp(self):
        stack = ExitStack()
        self.addCleanup(stack.close)
        base = Path(stack.enter_context(tempfile.TemporaryDirectory())).resolve()
        self.root = base/'updates'
        self.root.mkdir(mode=0o700)
        self.app = base/'current'/s.APP
        self.data = base/'data'
        self.dot = base/'dot-orca'
        self.roots = {'data':self.data,'dot-orca':self.dot}
        self.lock = self.data/'.profile-state-access/maintenance'
        self.active = self.root/'active.json'
        self.last = self.root/'last.json'
        self.candidate = self.root/'1.4.311'/s.APP
        (self.lock.parent/'participants').mkdir(parents=True)
        self.dot.mkdir()
        (self.dot/'notes').write_text('original')
        (self.data/'work').write_text('original')
        s.save(self.data/'orca-profile-index.json',dict(activeProfileId='lab'))
        for db,version,table in zip(s.databases(self.data),[3,2,56],[
                'profile_state_documents(domain TEXT)','agent_session_records(session_id TEXT)','runs(id TEXT)']):
            db.parent.mkdir(parents=True,exist_ok=True)
            with closing(sqlite3.connect(db)) as conn:
                conn.execute('CREATE TABLE '+table)
                conn.execute('PRAGMA user_version='+str(version))
        self.package(self.app,'1.4.310')
        self.package(self.candidate,'1.4.311')
        self.fields = 'p5\0'
        self.exe = str(self.app/s.EXE)
        self.alive = False
        self.start = 0
        def command(*args):
            if args[0] == '/usr/sbin/lsof':
                return self.fields
            if args[0] == '/bin/ps':
                return self.exe if '-p' in args else ''
            raise AssertionError(args)
        def bundle(app, version, legacy=False):
            s.owned(app)
            self.assertEqual((app/'version').read_text(), version)
            return s.digest(app/'version')
        for name, fn in dict(command=command,bundle=bundle,alive=lambda pid:self.alive,
                             machine_identity=lambda:'machine',boot_identity=lambda:'boot',
                             process_identity=lambda pid:'darwin-utc-start-ms:'+str(self.start),
                             space=lambda root:None,check_cli=lambda *a:None,
                             start=lambda *a:(_ for _ in ()).throw(Crash())).items():
            stack.enter_context(patch.object(s,name,fn))
        stack.enter_context(patch.object(s.socket,'gethostname',return_value='fixture'))
        self.record = dict(format=s.MANAGED,id=str(uuid.uuid4()),version='1.4.311',previous='1.4.310',
                           old=s.bundle(self.app,'1.4.310'),digest=s.bundle(self.candidate,'1.4.311'),
                           oldInode=self.app.stat().st_ino,nextInode=self.candidate.stat().st_ino)
        self.pair = self.root/('pair-'+self.record['id'])
        self.trial = self.root/(self.record['id']+'.trial')

    def package(self, app, version):
        resources = app/'Contents/Resources/orca-custom'
        resources.mkdir(parents=True)
        for name in ('snapshot.json','install.py','update.mjs','policy.mjs'):
            (resources/name).write_text('fixture')
        (app/'version').write_text(version)

    def begin(self, phase='trial'):
        pending = s.pending
        def stop(root,record,next_phase):
            if phase == 'swapping' and next_phase == 'trial':
                raise Crash()
            pending(root,record,next_phase)
        with patch.object(s,'pending',stop), self.assertRaises(Crash):
            s.switch(self.root,self.root,self.app,self.roots,self.record)
        self.assertEqual(s.read(self.active)['phase'],phase)

    def recover(self):
        return s.recover(self.root,self.app,self.roots)

    def test_archive_traversal(self):
        path = self.root/'release.zip'
        with s.zipfile.ZipFile(path,'w') as archive:
            archive.writestr(s.APP+'/Contents/Info.plist','fixture')
        s.check_zip(path)
        for target in ('../escape',s.APP+'/Contents/../../escape','other.app/file'):
            with s.zipfile.ZipFile(path,'w') as archive:
                archive.writestr(target,'unsafe')
            with self.assertRaises(s.Blocked):
                s.check_zip(path)
        with s.zipfile.ZipFile(path,'w') as archive:
            link = s.zipfile.ZipInfo(s.APP+'/Contents/link')
            link.external_attr = s.stat.S_IFLNK<<16
            archive.writestr(link,'internal')
            archive.writestr(s.APP+'/Contents/link/path','unsafe')
        with self.assertRaises(s.Blocked):
            s.check_zip(path)

    def signed_trial(self):
        old = dict(repository='example/custom',key='fixture',private=True,protocol=1,
                   serial=4,version='1.4.310',base='a'*40,commit='b'*40,snapshot='c'*64)
        new = dict(old,version='1.4.311',serial=5,base='d'*40)
        for app,info in [(self.app,old),(self.candidate,new)]:
            s.save(app/'Contents/Resources/orca-custom/release.json',info)
        self.record['release']=new
        self.candidate.parent.rename(self.root/'1.4.311-r5')
        self.candidate=self.root/'1.4.311-r5'/s.APP
        self.begin()
    def commit_signed(self):
        self.signed_trial()
        record = s.read(self.active)
        record['phase']='committed'
        s.save(self.last,record)
        self.active.unlink()
        return record

    def test_healthy_restore_preflight_failure(self):
        previous = self.commit_signed()
        for error in ['space','clone','exchange']:
            with patch.object(s,error,side_effect=s.Blocked(error)),self.assertRaises(s.Blocked):
                s.restore(self.root,self.app,self.roots)
            self.assertFalse(self.lock.exists() or self.active.exists() or (self.root/'restore-prepare.json').exists())
            self.assertEqual(list(self.root.glob('saved-work-*')),[])
            self.assertEqual(s.read(self.last),previous)
            self.assertEqual((self.app/'version').read_text(),previous['version'])
        with patch.object(s,'no_writers',side_effect=[None,s.Blocked('busy')]),self.assertRaises(s.Blocked):
            s.restore(self.root,self.app,self.roots)
        self.assertFalse(self.active.exists() or self.lock.exists())
        self.assertEqual(s.read(self.last),previous)

    def test_active_restore_denied_before_first_exchange(self):
        self.signed_trial()
        previous = dict(s.read(self.active),id=str(uuid.uuid4()),phase='committed')
        s.save(self.last,previous)
        healthy = self.trial.with_suffix('.healthy')
        s.save(self.trial,42)
        s.save(healthy,42)
        (self.data/'work').write_text('trial work')
        for phase in ('trial','committed'):
            prior = dict(s.read(self.active),phase=phase)
            s.save(self.active,prior)
            for error in ('clone','exchange','exchange'):
                with patch.object(s,error,side_effect=PermissionError('synthetic denial')),self.assertRaises(PermissionError):
                    s.restore(self.root,self.app,self.roots)
                self.assertEqual(s.read(self.active),prior)
                self.assertEqual(s.read(self.last),previous)
                self.assertEqual((s.read(self.trial),s.read(healthy)),(42,42))
                self.assertFalse(self.lock.exists() or (self.root/'restore-prepare.json').exists())
                self.assertEqual(list(self.root.glob('saved-work-*')),[])
                self.assertEqual((self.data/'work').read_text(),'trial work')
        self.assertEqual(self.recover(),prior['id'])

    def test_oversize_trial_preparation_keeps_original(self):
        self.signed_trial()
        prior = s.read(self.active)
        prior['extra']='x'*(65520-len(json.dumps(prior)))
        s.save(self.active,prior)
        with self.assertRaisesRegex(s.Blocked,'too large'):
            s.restore(self.root,self.app,self.roots)
        self.assertEqual(s.read(self.active),prior)
        self.assertFalse(self.lock.exists() or (self.root/'restore-prepare.json').exists())

    def test_trial_restore_crash_before_exchange(self):
        self.signed_trial()
        prior = s.read(self.active)
        s.save(self.trial,42)
        with patch.object(s,'exchange',side_effect=Crash()),self.assertRaises(Crash):
            s.restore_pair(self.root,self.app,self.roots)
        staged = s.read(self.active)
        saved = self.root/('saved-work-'+staged['savedWork'])
        with patch.object(s,'owner_exited',return_value=True):
            changed = dict(staged,digest='0'*64)
            s.save(self.active,changed)
            with self.assertRaises(s.Blocked):
                s.cancel_preparation(self.root,self.app,self.roots)
            self.assertEqual(s.read(self.active),changed)
            self.assertTrue(self.lock.exists() and saved.exists())
            s.save(self.active,staged)
            s.cancel_preparation(self.root,self.app,self.roots)
        self.assertEqual(s.read(self.active),prior)
        self.assertEqual(s.read(self.trial),42)
        self.assertFalse(self.lock.exists() or saved.exists())
        self.assertEqual(self.recover(),prior['id'])

    def test_trial_restore_crash_after_first_exchange(self):
        self.signed_trial()
        (self.data/'work').write_text('trial work')
        actual = s.exchange
        def interrupt(a,b):
            actual(a,b)
            raise Crash()
        with patch.object(s,'exchange',interrupt),self.assertRaises(Crash):
            s.restore_pair(self.root,self.app,self.roots)
        staged = s.read(self.active)
        saved = self.root/('saved-work-'+staged['savedWork'])
        with patch.object(s,'owner_exited',return_value=True):
            s.cancel_preparation(self.root,self.app,self.roots)
            self.assertEqual(s.read(self.active),staged)
            self.assertTrue(self.lock.exists() and (saved/'data/.profile-state-access/maintenance').exists())
            s.restore(self.root,self.app,self.roots)
        self.assertEqual((saved/'data/work').read_text(),'trial work')
        self.assertFalse(self.active.exists() or self.lock.exists())

    def test_preparation_crash_and_other_transaction(self):
        record = self.commit_signed()
        # Simulate process death before the first exchange, with the journal and both barriers intact.
        with patch.object(s,'exchange',side_effect=Crash()),self.assertRaises(Crash):
            s.restore_pair(self.root,self.app,self.roots)
        staged = s.read(self.active)
        saved = self.root/('saved-work-'+staged['savedWork'])
        self.assertTrue(self.lock.exists() and saved.exists())
        other = dict(staged,id=str(uuid.uuid4()))
        s.save(self.active,other)
        with self.assertRaises(s.Blocked):
            s.cancel_preparation(self.root,self.app,self.roots)
        self.assertEqual(s.read(self.active),other)
        self.assertTrue(self.lock.exists() and saved.exists())
        s.save(self.active,staged)
        with patch.object(s,'owner_exited',return_value=True):
            s.cancel_preparation(self.root,self.app,self.roots)
        self.assertFalse(self.active.exists() or self.lock.exists() or saved.exists())
        self.assertEqual(s.read(self.last),record)

    def test_restore_after_first_swap_preserves_work(self):
        record = self.commit_signed()
        (self.data/'work').write_text('new work')
        actual=s.exchange
        def stop(a,b):
            actual(a,b)
            raise Crash()
        with patch.object(s,'exchange',stop),self.assertRaises(Crash):
            s.restore_pair(self.root,self.app,self.roots)
        staged=s.read(self.active)
        with patch.object(s,'owner_exited',return_value=True),patch.object(s,'daemons') as retire:
            s.restore(self.root,self.app,self.roots)
            retire.assert_called_once_with(self.data,self.app,record['version'],True)
        saved=self.root/('saved-work-'+staged['savedWork'])
        self.assertEqual((saved/'data/work').read_text(),'new work')
        self.assertFalse(self.active.exists() or self.lock.exists())

    def test_restore_blocked_by_live_daemon(self):
        record=self.commit_signed()
        with patch.object(s,'daemons',side_effect=s.Blocked('busy')) as retire,self.assertRaises(s.Blocked):
            s.restore(self.root,self.app,self.roots)
        retire.assert_called_once_with(self.data,self.app,record['version'],True)
        self.assertFalse(self.active.exists() or self.lock.exists())
        self.assertEqual(s.read(self.last),record)

    def test_terminal_host_identity_and_idle_retirement(self):
        directory=self.data/'daemon'
        directory.mkdir(mode=0o700)
        host = self.data/'daemon-host/macos'/('terminal-host-'+'a'*40)/'app.noindex/Orca Agents.app'
        exe = host/'Contents/MacOS/Orca Agents'
        exe.parent.mkdir(parents=True)
        exe.write_text('fixture')
        plist=host/'Contents/Info.plist'
        plist.write_bytes(s.plistlib.dumps({'CFBundleShortVersionString':'1.4.311'}))
        pid=8800
        entry=self.app/'Contents/Resources/app.asar.unpacked/out/main/daemon-entry.js'
        meta=dict(pid=pid,startedAtMs=10,launchNonce='fixture',entryPath=str(entry),appVersion='1.4.311',spawnerExecPath=str(exe))
        s.save(directory/'daemon-v74.pid',meta)
        (directory/'daemon-v74.token').write_text('synthetic')
        (directory/'daemon-v74.token').chmod(0o600)
        self.alive=True
        display=subprocess.CompletedProcess([],0,stdout=('Executable='+str(exe)+'\nCDHash='+'a'*40).encode())
        def run():
            return s.daemons(self.data,self.app,'1.4.311',True)
        with patch.object(s,'verify_signer'),patch.object(s.subprocess,'run',return_value=display):
            s.verify_daemon_host(self.data,self.app,meta)
            with self.assertRaises(s.Blocked):
                s.verify_daemon_host(self.data,self.app,dict(meta,appVersion='1.4.312'))
            with self.assertRaises(s.Blocked):
                s.verify_daemon_host(self.data,self.app,dict(meta,spawnerExecPath=str(self.data/'other/host/file')))
            display.stdout=b'Executable=other'
            with self.assertRaises(s.Blocked):
                s.verify_daemon_host(self.data,self.app,meta)
        idle=dict(sessions=[],liveRelays=0,runningRelays=0,outstandingRelays=0)
        with patch.object(s,'idle_daemon',return_value=(pid,object())),patch.object(s,'rpc') as rpc,patch.object(s,'wait_exit') as exited:
            rpc.return_value={'payload':{'retiring':False}}
            with self.assertRaises(s.Blocked):
                run()
            exited.assert_not_called()
            self.assertEqual(rpc.call_args.args[1]['type'],'shutdownIfIdle')
            rpc.return_value={'payload':{'retiring':True}}
            self.assertEqual(run(),{pid})
            exited.assert_called_once_with(pid,15)
        for busy in [dict(idle,sessions=[{}]),dict(idle,liveRelays=1),dict(idle,liveRelays=1,outstandingRelays=1)]:
            with self.assertRaises(s.Blocked):
                s.require_idle(pid,busy)

    def test_isolated_v74_retirement_handshake(self):
        with tempfile.TemporaryDirectory(dir='/private/tmp') as tmp,ThreadPoolExecutor(max_workers=1) as pool:
            data=Path(tmp)
            for rel,entry in [('daemon','daemon-entry.js'),('daemon/relay','daemon-relay-entry.js')]:
                directory=data/rel
                directory.mkdir(mode=0o700)
                meta=dict(pid=2345,startedAtMs=10,launchNonce='synthetic',
                          entryPath=str(self.app/'Contents/Resources/app.asar.unpacked/out/main'/entry),
                          appVersion='1.4.311',spawnerExecPath=str(self.app/s.EXE))
                s.save(directory/'daemon-v74.pid',meta)
                token=directory/'daemon-v74.token'
                token.write_text('synthetic')
                token.chmod(0o600)
                self.alive=True
                with s.socket.socket(s.socket.AF_UNIX) as server:
                    server.bind(str(directory/'daemon-v74.sock'))
                    server.settimeout(3)
                    server.listen()
                    def serve(inventory):
                        with ExitStack() as stack:
                            def receive(stream,kind,response):
                                msg=json.loads(stream.readline())
                                self.assertEqual(msg['type'],kind)
                                stream.write(json.dumps(dict(ok=True,id=msg.get('id'),**response)).encode()+b'\n')
                                stream.flush()
                                return msg
                            for role in ('control','stream'):
                                conn=stack.enter_context(server.accept()[0])
                                conn.settimeout(3)
                                stream=stack.enter_context(conn.makefile('rwb'))
                                hello=receive(stream,'hello',dict(daemonIdentity=meta))
                                self.assertEqual((hello['role'],hello['token'],hello['version']),(role,'synthetic',74))
                                if role=='control':
                                    control=stream
                            receive(control,'listSessions',dict(payload=inventory))
                            if inventory['sessions'] or inventory['liveRelays']:
                                self.assertEqual(control.readline(),b'')
                            else:
                                receive(control,'shutdownIfIdle',dict(payload=dict(retiring=True)))
                    for sessions,relays in [([{}],0),([],1),([],0)]:
                        future=pool.submit(serve,dict(sessions=sessions,liveRelays=relays,runningRelays=0))
                        with patch.object(s,'wait_exit') as wait:
                            if sessions or relays:
                                with self.assertRaises(s.Blocked):
                                    s.daemons(data,self.app,'1.4.311',True)
                                wait.assert_not_called()
                            else:
                                s.daemons(data,self.app,'1.4.311',True)
                                wait.assert_called_once_with(2345,15)
                        future.result(timeout=4)
                (directory/'daemon-v74.pid').unlink()

    def test_legacy_retirement_queue_and_invalid_cache(self):
        self.signed_trial()
        old = dict(self.record,id=str(uuid.uuid4()))
        prior = dict(self.record,id=str(uuid.uuid4()),retire=old)
        s.save(self.last,prior)
        (self.root/'ready.json').write_text('{')
        s.restore(self.root,self.app,self.roots)
        self.assertEqual([item['id'] for item in s.read(self.last)['retire']],[old['id'],self.record['id']])
        self.assertFalse(self.active.exists())

    def test_build_lock_symlink(self):
        path=self.root/'build-lock.sqlite'
        target=self.root/'user-file'
        target.write_text('keep')
        path.symlink_to(target)
        with self.assertRaises(s.Blocked),s.build_lock(self.root):
            self.fail('unexpected lock')
        self.assertEqual(target.read_text(),'keep')

    def test_signed_release_restore_after_exchange_crash(self):
        self.signed_trial()
        (self.data/'work').write_text('new work')
        (self.dot/'notes').write_text('new notes')
        (self.app/'version').write_text('cannot launch')
        actual = s.exchange
        def interrupt(a,b):
            actual(a,b)
            if a==self.dot:
                raise Crash()
        with patch.object(s,'exchange',interrupt), self.assertRaises(Crash):
            s.restore(self.root,self.app,self.roots)
        self.assertEqual(s.read(self.active)['phase'],'restoring')
        self.assertTrue(self.lock.exists())
        with patch.object(s,'owner_exited',return_value=True):
            s.restore(self.root,self.app,self.roots)
        self.assertFalse(self.active.exists() or self.lock.exists())
        self.assertEqual((self.data/'work').read_text(),'original')
        self.assertEqual((self.dot/'notes').read_text(),'original')
        self.assertEqual((self.app/'version').read_text(),'1.4.310')
        saved = self.root/('saved-work-'+s.read(self.last)['savedWork'])
        self.assertEqual((saved/'data/work').read_text(),'new work')
        self.assertEqual((saved/'dot-orca/notes').read_text(),'new notes')
        s.verify_pair(self.pair,s.read(self.last))

    def test_release_downgrade_and_channel_change(self):
        old = dict(repository='example/custom',key='fixture',private=True,protocol=1,serial=4,
                   version='1.4.310',base='a'*40,commit='b'*40,snapshot='c'*64)
        s.save(self.app/'Contents/Resources/orca-custom/release.json',old)
        for fields in [dict(serial=4),dict(key='other'),dict(base='d'*40),dict(protocol=0)]:
            new = {**old,'serial':5,**fields}
            s.save(self.candidate/'Contents/Resources/orca-custom/release.json',new)
            with self.assertRaises(s.Blocked):
                s.check_release(self.app,self.candidate,dict(self.record,release=new,version=old['version']))
        new = dict(old,serial=5)
        s.save(self.candidate/'Contents/Resources/orca-custom/release.json',new)
        s.check_release(self.app,self.candidate,dict(self.record,release=new,version=old['version']))

    def test_locked_until_trial(self):
        self.begin('swapping')
        self.assertTrue(self.lock.exists())
        (self.dot/'notes').write_text('changed')
        with self.assertRaises(s.Blocked):
            self.recover()
        self.assertTrue(self.lock.exists() and (self.pair/s.APP).exists())
        (self.dot/'notes').write_text('original')
        self.recover()
        self.assertFalse(self.active.exists() or self.lock.exists())

    def test_occupied_and_writer(self):
        self.begin('swapping')
        self.candidate.symlink_to(self.app)
        with self.assertRaises(s.Blocked):
            self.recover()
        self.assertTrue(self.lock.exists() and (self.pair/s.APP).exists())
        self.candidate.unlink()
        for path in (self.dot/'notes',self.data/'work',self.app/'version'):
            self.fields = 'p8\0f4\0aw\0tREG\0n'+str(path)+'\0'
            with self.assertRaises(s.Blocked):
                self.recover()
            self.assertTrue(self.lock.exists() and (self.pair/s.APP).exists())
        self.fields = 'p5\0'
        self.recover()
        self.assertEqual(self.app.stat().st_ino,self.record['oldInode'])

    def test_writer_before_rollback(self):
        self.begin('swapping')
        self.fields = 'p8\0f4\0au\0tREG\0n'+str(self.dot/'notes')+'\0'
        with self.assertRaises(s.Blocked):
            self.recover()
        self.assertTrue(self.lock.exists() and (self.pair/s.APP).exists())

    def interrupt_delete(self,pair,action,filename='owner.json'):
        unlink = os.unlink
        def interrupt(path,*args,**kwargs):
            unlink(path,*args,**kwargs)
            if Path(path).name == filename:
                raise Crash()
        with patch.object(os,'unlink',interrupt), self.assertRaises(Crash):
            action()

        self.assertTrue(pair.exists() and not (pair/filename).exists())

    def test_reenter_undo(self):
        self.begin('swapping')
        self.interrupt_delete(self.pair,self.recover)
        self.assertTrue(self.active.exists())
        self.recover()
        self.assertFalse(self.pair.exists() or self.active.exists())
        self.assertEqual(self.app.stat().st_ino,self.record['oldInode'])

    def test_commit_busy_then_retry(self):
        first,old = self.snapshot()
        s.publish_pair(self.root,old)
        self.begin()
        token = self.record['id']
        self.alive = True
        s.save(self.trial,44)
        s.save(self.root/(token+'.healthy'),44)
        self.start = int(self.trial.stat().st_birthtime*1000)+2000
        def commit():
            s.commit(self.root,self.root,self.app,self.roots,token,44,[3,2,56])
        with self.assertRaises(s.Blocked):
            commit()
        self.assertTrue(self.active.exists() and first.exists())
        self.start = 0
        self.fields = 'p8\0f4\0ar\0tREG\0n'+str(first/'data/work')+'\0'
        with patch.object(s,'clean_candidates') as clean:
            commit()
            clean.assert_called_once()
        self.assertTrue(first.exists() and self.pair.exists() and not self.active.exists())
        self.fields = 'p5\0'
        s.publish_pair(self.root,s.read(self.last))
        self.assertEqual(list(self.root.glob('pair-*')),[self.pair])

    def interrupt_sqlite(self,action,statement='PRAGMA quick_check'):
        paths = []
        class Interrupted(sqlite3.Connection):
            def execute(db,sql,*args):
                cursor = super().execute(sql,*args)
                if sql == statement:
                    paths.append(Path(super().execute('PRAGMA database_list').fetchone()[2]))
                    raise Crash()
                return cursor
        connect = sqlite3.connect
        def open_clone(*args,**kwargs):
            return connect(*args,factory=Interrupted,**kwargs)
        # Simulate process loss without allowing TemporaryDirectory to unwind or finalize.
        with patch.object(sqlite3,'connect',open_clone), \
                patch.object(tempfile.TemporaryDirectory,'cleanup',lambda *a:None), \
                patch.object(tempfile.TemporaryDirectory,'_cleanup',classmethod(lambda *a,**kw:None)), \
                self.assertRaises(Crash):
            action()
        self.assertEqual(len(paths),1)
        self.assertTrue(paths[0].is_file())
        self.assertEqual(paths[0].parent.stat().st_mode & 0o077,0)
        return paths[0]

    def test_quick_check_backup_interruption(self):
        before = s.manifest(self.roots)
        scratch = self.interrupt_sqlite(lambda:s.switch(self.root,self.root,self.app,self.roots,self.record))
        self.assertEqual(s.read(self.active)['phase'],'backup')
        self.recover()
        self.assertFalse(self.active.exists() or self.lock.exists() or self.pair.exists())
        self.assertEqual(self.app.stat().st_ino,self.record['oldInode'])
        self.assertEqual(s.manifest(self.roots),before)
        self.assertEqual(scratch.parent.parent,self.root)

    def bootstrap(self):
        self.package(self.pair/s.APP,'1.4.310')
        self.pair.chmod(0o700)
        s.manifest(self.roots,self.pair)
        return lambda:s.register_bootstrap(self.root,self.record['id'],'1.4.310','1.4.311')

    def test_quick_check_bootstrap_interruption(self):
        register = self.bootstrap()
        copies = {'data':self.pair/'data','dot-orca':self.pair/'dot-orca'}
        before = s.manifest(copies)
        scratch = self.interrupt_sqlite(register)
        register()
        s.verify_pair(self.pair,s.read(self.last))
        self.assertEqual(s.manifest(copies),before)
        self.assertEqual(scratch.parent.parent,self.root)

    def test_bootstrap_metadata_retry(self):
        register = self.bootstrap()
        replace = os.replace
        for name in ('owner.json','verified.json'):
            def interrupt(src,dst):
                if dst == self.pair/name:
                    raise Crash()
                replace(src,dst)
            with patch.object(os,'replace',interrupt),self.assertRaises(Crash):
                register()
        register()
        s.verify_pair(self.pair,s.read(self.last))

    def test_unrecognized_scratch_rejected(self):
        register = self.bootstrap()
        unknown = self.pair/'.db-check-foreign'
        unknown.symlink_to(self.data)
        with self.assertRaises(s.Blocked):
            register()
        self.assertTrue(unknown.is_symlink())
        unknown.unlink()
        unknown.mkdir()
        with self.assertRaises(s.Blocked):
            register()
        self.assertTrue(unknown.is_dir())
        unknown.rmdir()
        s.save(self.pair/'owner.json',dict(id=str(uuid.uuid4()),format=s.MANAGED))
        with self.assertRaises(s.Blocked):
            register()
        self.assertFalse(self.last.exists())

    def test_commit_check_interruption(self):
        self.begin()
        token = self.record['id']
        self.alive = True
        s.save(self.trial,44)
        s.save(self.root/(token+'.healthy'),44)
        def commit():
            s.commit(self.root,self.root,self.app,self.roots,token,44,[3,2,58])
        with self.assertRaises(s.Blocked):
            commit()
        with closing(sqlite3.connect(s.databases(self.data)[2])) as db:
            db.execute('PRAGMA user_version=58')
        before = s.manifest(self.roots)
        scratch = self.interrupt_sqlite(commit,'PRAGMA user_version')
        self.assertEqual(scratch.parent.parent,self.root)
        self.assertTrue(self.active.exists() and self.pair.exists())
        commit()
        self.assertEqual(s.manifest(self.roots),before)
        self.assertFalse(self.active.exists())
        s.verify_pair(self.pair,s.read(self.last))

    def test_wal_verification_private_clone(self):
        db = s.databases(self.data)[0]
        with closing(sqlite3.connect(db)) as live:
            self.assertEqual(live.execute('PRAGMA journal_mode=WAL').fetchone(),('wal',))
            live.execute('PRAGMA wal_autocheckpoint=0')
            live.execute('PRAGMA user_version=42')
            live.commit()
            register = self.bootstrap()
            copies = {'data':self.pair/'data','dot-orca':self.pair/'dot-orca'}
            clone = s.databases(copies['data'])[0]
            self.assertTrue(Path(str(clone)+'-wal').is_file())
            Path(str(clone)+'-shm').unlink(missing_ok=True)
            original = s.manifest(self.roots)
            before = s.manifest(copies)
            with self.assertRaisesRegex(s.Blocked,'migration incomplete'):
                s.check_databases(copies['data'],self.root,[3,2,56])
            s.check_databases(copies['data'],self.root,[42,2,56])
            register()
            self.assertEqual(s.manifest(copies),before)
            self.assertEqual(s.manifest(self.roots),original)
            self.assertFalse(list(self.root.glob('.db-check-*')))

    def test_corrupt_database_blocks_registration(self):
        register = self.bootstrap()
        broken = s.databases(self.pair/'data')[2]
        broken.write_bytes(b'broken database')
        before = s.manifest({'data':self.pair/'data'})
        with self.assertRaises(sqlite3.DatabaseError):
            register()
        self.assertEqual(s.manifest({'data':self.pair/'data'}),before)
        self.assertFalse(self.last.exists() or (self.pair/'verified.json').exists())
        self.assertFalse(list(self.root.glob('.db-check-*')))

    def test_database_scratch_private(self):
        self.root.chmod(0o755)
        with self.assertRaises(s.Blocked):
            s.check_databases(self.data,self.root)
        self.root.chmod(0o700)
        s.check_databases(self.data,self.root)
        self.assertFalse(list(self.root.glob('.db-check-*')))
        self.bootstrap()
        with self.assertRaises(s.Blocked):
            s.check_databases(self.pair/'data',self.pair)

    def test_foreign_trial_pid(self):
        self.begin()
        s.save(self.trial,44)
        command = s.command
        def identity(*args):
            return self.exe if args[-1] == 'uid=,comm=' else command(*args)
        with patch.object(s,'alive',side_effect=PermissionError()), patch.object(s,'command',identity):
            for self.exe in ('', 'unknown', str(os.getuid())+' /fixture/other',
                             '123456 '+str(self.app/s.EXE)):
                with self.assertRaises(s.Blocked):
                    self.recover()
                self.assertTrue(self.trial.exists())
            self.exe = str(os.getuid()+1)+' /fixture/unrelated'
            self.fields = 'p8\0f4\0au\0tREG\0n'+str(self.dot/'notes')+'\0'
            with self.assertRaisesRegex(s.Blocked,'still in use'):
                self.recover()
            self.assertTrue(self.trial.exists())
            self.fields = 'p5\0'
            self.assertEqual(self.recover(),self.record['id'])
        self.assertFalse(self.trial.exists())
        self.assertTrue(self.active.exists() and self.pair.exists())

    def interrupt_metadata(self,name):
        replace = os.replace
        def interrupt(src,dst):
            if dst == self.pair/name:
                self.staged = Path(src)
                raise Crash()
            replace(src,dst)
        with patch.object(os,'replace',interrupt),self.assertRaises(Crash):
            s.switch(self.root,self.root,self.app,self.roots,self.record)
        self.assertTrue(self.staged.exists())
        self.assertEqual(s.read(self.active)['phase'],'backup')

    def test_owner_interrupted(self):
        self.interrupt_metadata('owner.json')
        self.recover()
        self.assertFalse(self.active.exists() or self.staged.exists() or self.pair.exists())
        self.assertEqual((self.dot/'notes').read_text(),'original')

    def test_verified_interrupted(self):
        self.interrupt_metadata('verified.json')
        self.recover()
        self.assertFalse(self.active.exists() or self.staged.exists() or self.pair.exists())
        self.assertEqual(self.record['oldInode'],self.app.stat().st_ino)

    def test_pending_replaced(self):
        self.interrupt_metadata('owner.json')
        self.staged.unlink()
        self.staged.symlink_to(self.dot/'notes')
        unknown = self.pair/'tmp-dont-delete'
        unknown.write_text('personal')
        with self.assertRaises(s.Blocked):
            self.recover()
        self.assertEqual(unknown.read_text(),'personal')
        unknown.unlink()
        self.recover()
        self.assertTrue(self.staged.is_symlink())
        self.assertEqual((self.dot/'notes').read_text(),'original')

    def test_pending_incomplete(self):
        self.interrupt_metadata('verified.json')
        self.staged.write_bytes(b'{')
        self.recover()
        self.assertFalse(self.active.exists() or self.pair.exists())
        self.assertEqual(self.staged.read_bytes(),b'{')

    def test_replaced_trial_receipt(self):
        self.begin()
        s.save(self.trial,44)
        release = s.release_maintenance
        def replace(*args):
            release(*args)
            s.save(self.trial,55)
        with patch.object(s,'release_maintenance',replace),self.assertRaises(s.Blocked):
            self.recover()
        self.assertEqual(s.read(self.trial),55)

    def test_busy_head(self):
        first,one = self.snapshot()
        s.publish_pair(self.root,one)
        self.fields = 'p8\0f4\0ar\0tREG\0n'+str(first/'data/work')+'\0'
        second,two = self.snapshot()
        with self.assertRaises(s.Blocked):
            s.publish_pair(self.root,two)
        self.fields = 'p8\0f4\0ar\0tREG\0n'+str(second/'data/work')+'\0'
        third,three = self.snapshot()
        with self.assertRaises(s.Blocked):
            s.publish_pair(self.root,three)
        self.assertFalse(first.exists())
        self.assertTrue(second.exists() and third.exists())
        self.assertEqual([item['id'] for item in s.read(self.last)['retire']],[two['id']])
        self.fields = 'p5\0'
        s.publish_pair(self.root,s.read(self.last))
        self.assertEqual(list(self.root.glob('pair-*')),[third])

    def crashed_trial(self):
        self.begin()
        pid = 811
        s.save(self.trial,pid)
        token = str(uuid.uuid4())
        folder = self.lock.parent/'participants'/token
        folder.mkdir()
        self.participant = folder/(token+'.owner')
        s.save(self.participant,dict(token=token,pid=pid,platform='darwin',machineIdentity='machine',
                                     bootIdentity='boot',host='fixture',pidNamespace=None,
                                     processStartIdentity='darwin-utc-start-ms:1000'))
        self.service = self.data/'orcad.lock'
        s.save(self.service,dict(pid=pid,role='desktop',identity=str(os.getuid()),machineIdentity='machine',
                                startedAtMs=1000,host='fixture',nonce=str(uuid.uuid4())))
        self.runtime = self.data/'orca-runtime.json'
        s.save(self.runtime,dict(pid=pid,runtimeId=str(uuid.uuid4()),startedAt=1000,transports=[]))
        return s.manifest(self.roots)

    def test_short_name_reuse_same_user(self):
        before = self.crashed_trial()
        self.alive = True
        self.exe = 'fixture-task'
        self.start = int(self.runtime.stat().st_birthtime*1000)
        with self.assertRaises(s.Blocked):
            self.recover()
        self.start += 30000
        self.assertEqual(self.recover(),self.record['id'])
        self.assertEqual(s.manifest(self.roots),before)

    def test_other_uid_with_leases(self):
        before = self.crashed_trial()
        original = s.command
        def ps(*args):
            if args[-1] == 'uid=,comm=':
                return str(os.getuid()+1)+' (fixture-worker)'
            return original(*args)
        with patch.object(s,'command',ps),patch.object(s,'alive',side_effect=PermissionError(errno.EPERM,'fixture')):
            self.assertEqual(self.recover(),self.record['id'])
        self.assertEqual(s.manifest(self.roots),before)

    def test_foreign_locks_never_reclaimed(self):
        self.crashed_trial()
        for path,key in [(self.participant,'machineIdentity'),(self.service,'identity'),
                         (self.runtime,'host'),(self.participant,'token')]:
            original = s.read(path)
            s.save(path,{**original,key:'not-local'})
            with self.assertRaises(s.Blocked):
                self.recover()
            self.assertTrue(self.active.exists() and self.trial.exists())
            self.assertEqual(s.read(path)[key],'not-local')
            s.save(path,original)

    def test_distinct_live_service(self):
        self.crashed_trial()
        self.alive = True
        self.exe = '/fixture/other'
        s.save(self.runtime,{**s.read(self.runtime),'pid':812})
        def start(pid):
            return 'darwin-utc-start-ms:'+str(0 if pid==812 else int(self.runtime.stat().st_birthtime*1000)+5000)
        with patch.object(s,'process_identity',start),self.assertRaises(s.Blocked):
            self.recover()
        self.assertTrue(self.trial.exists() and self.active.exists())

    def test_exit_during_query(self):
        self.begin()
        s.save(self.trial,823)
        original = s.command
        def ps(*args):
            if '-p' in args:
                raise subprocess.CalledProcessError(1,args)
            return original(*args)
        with patch.object(s,'command',ps):
            with patch.object(s,'alive',return_value=True),self.assertRaises(s.Blocked):
                self.recover()
            self.assertTrue(self.trial.exists())
            with patch.object(s,'alive',side_effect=[True,False]):
                self.assertEqual(self.recover(),self.record['id'])

    def test_missing_prior_and_placeholder(self):
        old,record = self.snapshot()
        s.publish_pair(self.root,record)
        shutil.rmtree(old)
        old.symlink_to(self.data)
        current,next_record = self.snapshot()
        with self.assertRaises(s.Blocked):
            s.publish_pair(self.root,next_record)
        self.assertTrue(old.is_symlink())
        self.assertEqual(s.read(self.last)['retire'][0]['id'],record['id'])
        old.unlink()
        old.mkdir()
        with self.assertRaises((s.Blocked,FileNotFoundError)):
            s.publish_pair(self.root,next_record)
        self.assertTrue(old.is_dir())
        old.rmdir()
        s.publish_pair(self.root,next_record)
        self.assertEqual(list(self.root.glob('pair-*')),[current])
        self.assertNotIn('retire',s.read(self.last))

    def test_finder_before_owner(self):
        self.interrupt_metadata('owner.json')
        metadata = self.pair/'.DS_Store'
        metadata.symlink_to(self.dot/'notes')
        with self.assertRaises(s.Blocked):
            self.recover()
        metadata.unlink()
        metadata.write_text('finder')
        self.recover()
        self.assertFalse(self.active.exists() or self.pair.exists())
        self.assertEqual((self.dot/'notes').read_text(),'original')

    def test_finder_during_undo(self):
        self.begin('swapping')
        self.interrupt_delete(self.pair,self.recover)
        metadata = self.pair/'.DS_Store'
        os.link(self.dot/'notes',metadata)
        with self.assertRaises(s.Blocked):
            self.recover()
        metadata.unlink()
        metadata.write_text('finder')
        self.recover()
        self.assertFalse(self.active.exists() or self.pair.exists())

    def test_finder_changed_during_retirement(self):
        old,one = self.snapshot()
        s.publish_pair(self.root,one)
        metadata = old/'.DS_Store'
        metadata.write_text('old')
        current,two = self.snapshot()
        def publish():
            s.publish_pair(self.root,two)
        self.interrupt_delete(old,publish,'work')
        metadata.write_text('new')
        publish()
        self.assertFalse(old.exists())
        self.assertTrue(current.exists())

    def test_bundle_links_interrupted(self):
        old,one = self.snapshot()
        paths = [old/s.APP/('resource-'+str(i)) for i in range(3)]
        paths[0].write_text('same')
        for target in paths[1:]:
            os.link(paths[0],target)
        s.publish_pair(self.root,one)
        current,two = self.snapshot()
        unlink = os.unlink
        def interrupt(path,*args,**kw):
            unlink(path,*args,**kw)
            if Path(path).name.startswith('resource-'):
                raise Crash()
        with patch.object(os,'unlink',interrupt),self.assertRaises(Crash):
            s.publish_pair(self.root,two)
        self.assertEqual(sum(path.exists() for path in paths),2)
        s.publish_pair(self.root,two)
        self.assertTrue(current.exists() and not old.exists())

    def test_bundle_external_link(self):
        old,one = self.snapshot()
        os.link(self.dot/'notes',old/s.APP/'external')
        s.publish_pair(self.root,one)
        current,two = self.snapshot()
        with self.assertRaises(s.Blocked):
            s.publish_pair(self.root,two)
        self.assertTrue(old.exists() and current.exists())
        self.assertEqual((self.dot/'notes').read_text(),'original')

    def test_refusal_second_owner_write(self):
        original = s.save
        def no_space(path,payload,*args,**kwargs):
            if self.record.get('phase')=='trial' and path.name.endswith('.owner'):
                raise OSError(errno.ENOSPC,'fixture')
            original(path,payload,*args,**kwargs)
        with patch.object(s,'save',no_space),patch.object(s,'start',side_effect=PermissionError(errno.EACCES,'fixture')):
            with self.assertRaises(OSError) as error:
                s.switch(self.root,self.root,self.app,self.roots,self.record)
        self.assertEqual(error.exception.errno,errno.ENOSPC)
        self.assertEqual(self.recover(),self.record['id'])
        self.assertEqual(self.app.stat().st_ino,self.record['nextInode'])
        self.assertFalse(self.lock.exists() or (self.lock.parent/('.update-'+self.record['id'])).exists())

    def test_lock_reentry_interruption(self):
        save = s.save
        release = s.release_maintenance
        def interrupt(path,payload,*args,**kwargs):
            if self.record.get('phase')=='trial' and path.name.endswith('.owner'):
                raise Crash()
            save(path,payload,*args,**kwargs)
        def leave_stage(data,record,*args,**kwargs):
            if self.lock.exists():
                release(data,record,*args,**kwargs)
        with patch.object(s,'save',interrupt),patch.object(s,'release_maintenance',leave_stage), \
                patch.object(s,'start',side_effect=PermissionError(errno.EACCES,'fixture')),self.assertRaises(Crash):
            s.switch(self.root,self.root,self.app,self.roots,self.record)
        stage = self.lock.parent/('.update-'+self.record['id'])
        self.assertTrue(stage.exists() and not self.lock.exists())
        unknown = stage/'unrecognized'
        unknown.write_text('keep')
        with self.assertRaises(s.Blocked):
            self.recover()
        self.assertTrue(unknown.exists())
        unknown.unlink()
        self.assertEqual(self.recover(),self.record['id'])
        self.assertFalse(stage.exists())

    def test_internal_link_changed_after_interrupt(self):
        old,one = self.snapshot()
        a,b = old/s.APP/'a',old/s.APP/'b'
        a.write_text('original')
        os.link(a,b)
        s.publish_pair(self.root,one)
        current,two = self.snapshot()
        unlink = os.unlink
        def interrupt(path,*args,**kwargs):
            unlink(path,*args,**kwargs)
            if Path(path).name in ('a','b'):
                raise Crash()
        with patch.object(os,'unlink',interrupt),self.assertRaises(Crash):
            s.publish_pair(self.root,two)
        left = a if a.exists() else b
        info = left.stat()
        left.write_text('modified')
        os.utime(left,ns=(info.st_atime_ns,info.st_mtime_ns))
        with self.assertRaises(s.Blocked):
            s.publish_pair(self.root,two)
        self.assertEqual(left.read_text(),'modified')
        self.assertTrue(current.exists())

    def test_custom_paths(self):
        paths = json.loads(Path(__file__).with_name('paths.json').read_bytes())
        self.assertEqual(paths,sorted(set(paths)))
        self.assertIn('config/orca-custom/recovery-check.py',paths)

    def dialog(self,phase):
        helper = 'Orca Custom Helper (GPU)'
        for app in [self.app,self.candidate]:
            framework = app/'Contents/Frameworks'
            for path in (app/s.EXE,framework/'Electron Framework.framework/Versions/A/Electron Framework',
                         framework/(helper+'.app')/'Contents/MacOS'/helper):
                path.parent.mkdir(parents=True,exist_ok=True)
                path.write_text('fixture')
                path.chmod(0o700)
        self.begin(phase)
        framework = self.app/'Contents/Frameworks'
        self.helper = framework/(helper+'.app')/'Contents/MacOS'/helper
        self.framework = framework/'Electron Framework.framework/Versions/A/Electron Framework'
        self.mapping = 'p52\0ftxt\0a \0tREG\0n'+str(self.framework)+'\0'
        self.fields = 'p51\0ftxt\0ar\0tREG\0n'+str(self.app/s.EXE)+'\0'+self.mapping
        self.processes = {51:(1,(50,0),self.app/s.EXE),52:(51,(51,0),self.helper)}
        original = s.command
        def command(*args):
            if args[0]=='/bin/ps' and '-ww' in args:
                return '\n'.join(f'{pid} {parent} {exe}' for pid,(parent,_,exe) in self.processes.items())
            return original(*args)
        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(patch.object(s,'command',command))
        stack.enter_context(patch.object(s.os,'getppid',return_value=51))
        stack.enter_context(patch.object(s,'process_snapshot',side_effect=self.processes.__getitem__,create=True))
        return lambda:s.recover(self.root,self.app,self.roots,51)

    def electron_handles(self):
        framework = self.app/'Contents/Frameworks'
        electron = framework/'Electron Framework.framework/Versions/A'
        code = [framework/(name+'.framework')/'Versions/A'/name
                for name in ['Squirrel','Mantle','ReactiveObjC']]
        code += [electron/'Libraries/libffmpeg.dylib', self.framework]
        resources = [electron/'Resources/icudtl.dat',electron/'Resources/v8_context_snapshot.arm64.bin',
                     self.app/'Contents/Resources/app.asar']
        for path in code + resources:
            path.parent.mkdir(parents=True,exist_ok=True)
            path.write_text('fixture')
            path.chmod(0o700 if path in code else 0o600)
        self.fields += 'p51\0'
        for path in code + resources[:2]:
            self.fields += 'ftxt\0a \0tREG\0n'+str(path)+'\0'
        for index,path in enumerate(resources,3):
            self.fields += 'f'+str(index)+'\0ar\0tREG\0n'+str(path)+'\0'
        return resources

    def test_electron_loaded_files_rollback(self):
        recover = self.dialog('swapping')
        self.electron_handles()
        self.assertIsNone(recover())
        self.assertFalse(self.lock.exists())

    def test_electron_loaded_files_retry(self):
        recover = self.dialog('trial')
        self.electron_handles()
        self.assertEqual(recover(),self.record['id'])

    def test_unverified_framework_mapping(self):
        recover = self.dialog('trial')
        base = self.app/'Contents/Frameworks'
        for rel in ['Electron Framework','Mantle.framework/Versions/B/Mantle',
                    'other/Electron Framework','other/libffmpeg.dylib',
                    'Electron Framework.framework/Versions/A/Libraries/extra.dylib']:
            path = base/rel
            path.parent.mkdir(parents=True,exist_ok=True)
            path.write_text('other')
            path.chmod(0o700)
            self.fields = 'p51\0ftxt\0a \0tREG\0n'+str(path)+'\0'
            with self.subTest(rel=rel),self.assertRaises(s.Blocked):
                recover()

    def test_electron_pak_reads(self):
        recover = self.dialog('swapping')
        resources = self.framework.parent/'Resources'
        for index,name in enumerate(('resources.pak','chrome_100_percent.pak','chrome_200_percent.pak',
                                     'zh_CN.lproj/locale.pak','es_419_NEUTER.lproj/locale.pak')):
            path = resources/name
            path.parent.mkdir(parents=True,exist_ok=True)
            path.write_text('resource')
            self.fields += f'p51\0f{17+index}\0ar\0tREG\0n{path}\0p52\0ftxt\0a \0tREG\0n{path}\0'
        self.assertIsNone(recover())
        self.assertFalse(self.lock.exists())

    def test_electron_pak_boundaries(self):
        recover = self.dialog('trial')
        resources = self.framework.parent/'Resources'
        for name in ('other.pak','chrome_300_percent.pak','zh_CN.lproj/other.pak','xx.lproj/locale.pak',
                     'zh_CN_OTHER.lproj/locale.pak','zh_CN.lproj/nested/locale.pak','other/resources.pak',
                     'zh_CN.lproj/locale.pak.bak'):
            path = resources/name
            path.parent.mkdir(parents=True,exist_ok=True)
            path.write_text('not allowed')
            self.fields = f'p51\0f17\0ar\0tREG\0n{path}\0'
            with self.subTest(name=name),self.assertRaises(s.Blocked):
                recover()
        path = resources/'resources.pak'
        path.write_text('resource')
        for fd,mode in [('3','w'),('4','u'),('txt','w'),('3',' ')]:
            self.fields = f'p52\0f{fd}\0a{mode}\0tREG\0n{path}\0'
            with self.assertRaises(s.Blocked):
                recover()
        self.fields = f'p52\0f3\0ar\0tREG\0n{path}\0'
        path.chmod(0o700)
        with self.assertRaises(s.Blocked):
            recover()
        path.unlink()
        path.symlink_to(self.data/'work')
        with self.assertRaises(s.Blocked):
            recover()
        path.unlink()
        os.link(self.data/'work',path)
        with self.assertRaises(s.Blocked):
            recover()
        self.assertTrue(self.active.exists())

    def test_electron_resource_rejections(self):
        recover = self.dialog('trial')
        icu,snapshot,asar = self.electron_handles()
        for pid,fd,mode,path in [(52,'4','u',icu),(51,'4','w',asar),(51,'3',' ',snapshot),
                                 (51,'3','r',self.data/'work'),(52,'8','r',self.dot/'notes'),
                                 (51,'5','r',self.framework),(51,'txt','r',self.helper),
                                 (80,'txt',' ',self.framework),(51,'9','r',str(asar.parent)+'/./app.asar'),
                                 (51,'6','r',str(asar.parent)+'/../Resources/app.asar')]:
            self.fields = f'p{pid}\0f{fd}\0a{mode}\0tREG\0n{path}\0'
            with self.subTest(fd=fd,mode=mode,path=path),self.assertRaises(s.Blocked):
                recover()
        self.fields = 'p52\0f8\0ar\0tREG\0n'+str(icu)+'\0'
        self.assertEqual(recover(),self.record['id'])
        icu.chmod(0o700)
        with self.assertRaises(s.Blocked):
            recover()
        icu.unlink()
        icu.symlink_to(asar)
        with self.assertRaises(s.Blocked):
            recover()
        icu.unlink()
        os.link(asar,icu)
        with self.assertRaises(s.Blocked):
            recover()
        self.assertTrue(self.active.exists())

    def test_crashpad_text_is_bound_to_the_running_app(self):
        relative = 'Contents/Frameworks/Electron Framework.framework/Versions/A/Helpers/chrome_crashpad_handler'
        exe = self.app/relative
        exe.parent.mkdir(parents=True)
        exe.write_bytes(b'handler')
        exe.chmod(0o755)
        alias = exe.parents[3]/'Helpers'
        alias.symlink_to('Versions/A/Helpers')
        identity = (1,(51,0),alias/exe.name)
        lines = f'Executable={exe}\nIdentifier=chrome_crashpad_handler-{"b"*40}\nCDHash={"a"*40}\n'
        mapped = f'p51\0ftxt\0a \0tREG\0n{exe}\0'
        self.fields = mapped
        def display(target):
            self.assertIn(target,(exe,'+51'))
            return lines
        check = lambda: s.no_writers(self.roots,self.app)
        cmd = s.command
        with patch.object(s,'process_snapshot',return_value=identity) as proc, \
                patch.object(s,'code_display',side_effect=display) as info, \
                patch.object(s,'verify_signer') as signer, patch.object(s,'command') as run:
            run.side_effect = lambda *a: '' if a[0]=='/usr/bin/codesign' else cmd(*a)
            check()
            signer.assert_called_once_with(self.app,'com.orca-custom.app')
            run.assert_any_call('/usr/bin/codesign','--verify','--deep','--strict',self.app)
            for field in [mapped.replace('a \0','aw\0'),mapped.replace('a \0','au\0'),mapped.replace('a \0','a?\0'),
                          mapped.replace('ftxt','fmem'),mapped.replace('tREG','tDIR').replace('a \0','aw\0'),
                          mapped.replace(str(exe),self.exe),mapped.replace(str(exe),str(alias/exe.name)),
                          mapped.replace(str(exe),str(self.data/relative)),mapped.replace(str(exe),str(self.dot/relative)),
                          mapped+f'f7\0au\0tREG\0n{self.dot}/notes\0',
                          mapped+f'f8\0ar\0tREG\0n{self.data}/profile-state.db-wal\0',
                          mapped+f'ftxt\0a \0tREG\0n{self.app}/another\0']:
                self.fields = field
                self.assertRaises(s.Blocked,check)
            self.fields = mapped
            self.assertRaises(s.Blocked,s.check_handles,[self.app])
            self.assertRaises(s.Blocked,s.check_handles,[self.app],True)
            proc.return_value = (1,(51,0),exe)
            check()
            proc.return_value = (1,(51,0),self.app/s.EXE)
            self.assertRaises(s.Blocked,check)
            proc.return_value = identity
            for bad in [lines.replace('a'*40,'c'*40),lines.replace(str(exe),self.exe),
                        lines.replace('chrome_crashpad_handler-','other-'),'',lines+'CDHash='+'a'*40+'\n']:
                info.side_effect = [lines,bad]
                self.assertRaises(s.Blocked,check)
            info.side_effect = display
            proc.side_effect = [identity,(1,(52,0),alias/exe.name)]
            self.assertRaises(s.Blocked,check)
            proc.side_effect = None
            signer.side_effect = s.Blocked('invalid signature')
            self.assertRaises(s.Blocked,check)
            # A verified mapping of current must not carry over to a moved recovery pair.
            pair = self.root/'pair-test'
            pair.mkdir()
            self.app.rename(pair/s.APP)
            self.fields = mapped.replace(str(self.app),str(pair/s.APP))
            self.assertRaises(s.Blocked,s.check_handles,[pair],True)

    def test_dialog_rollback(self):
        recover = self.dialog('swapping')
        self.assertIsNone(recover())
        self.assertEqual(self.app.stat().st_ino,self.record['oldInode'])
        self.assertFalse(self.lock.exists())

    def test_dialog_retry(self):
        recover = self.dialog('trial')
        s.save(self.trial,61)
        self.assertEqual(recover(),self.record['id'])
        self.assertFalse(self.trial.exists())

    def test_dialog_not_a_writer_exemption(self):
        recover = self.dialog('trial')
        original = self.processes[52]
        for parent,started,exe in [(1,(51,0),self.helper),(51,(49,0),self.helper),
                                   (51,(51,0),self.helper.parent/'chrome_crashpad_handler'),
                                   (51,(51,0),self.helper.parent/'Orca Custom Helper (GPU) copy'),
                                   (51,(51,0),self.app/s.EXE)]:
            self.processes[52] = (parent,started,exe)
            with self.assertRaises(s.Blocked):
                recover()
        self.processes[52] = original
        for field in ('ftxt\0au\0tREG\0n'+str(self.framework),'f3\0aw\0tREG\0n'+str(self.data/'work'),
                      'ftxt\0ar\0tREG\0n'+str(self.dot/'notes'),'ftxt\0a?\0tREG\0n'+str(self.framework),
                      'ftxt\0ar\0tREG\0n'+str(self.app/s.EXE)):
            self.fields = 'p52\0'+field+'\0'
            with self.assertRaises(s.Blocked):
                recover()
        self.fields = self.mapping
        with self.assertRaises(s.Blocked):
            self.recover()
        self.assertTrue(self.active.exists())

    def test_dialog_wrong_uid(self):
        # Simulate the Darwin process struct, never inspect a real foreign PID.
        import struct
        uid = os.getuid()
        with patch.object(s.ctypes,'CDLL') as lib:
            lib.return_value.proc_pidpath.return_value = 10
            for index in [5,7,9]:
                fields = [0]*12
                fields[3] = 52
                fields[5] = fields[7] = fields[9] = uid
                fields[index] += 1
                def info(pid,flavor,arg,buf,size):
                    buf.raw = struct.pack('=12I48s6I2Q',*fields,b'',*([0]*6),10,1)
                    return size
                lib.return_value.proc_pidinfo.side_effect = info
                with self.assertRaisesRegex(s.Blocked,'Unexpected process identity'):
                    s.process_snapshot(52)

    def test_dialog_alias_and_extra_instance(self):
        recover = self.dialog('trial')
        self.processes[55] = (1,(20,0),self.app/s.EXE)
        with self.assertRaises(s.Blocked):
            recover()
        del self.processes[55]
        self.helper.unlink()
        self.helper.symlink_to(self.framework)
        with self.assertRaises(s.Blocked):
            recover()
        self.assertTrue(self.active.exists())

    def test_helper_pid_changed(self):
        recover = self.dialog('swapping')
        original = s.command
        def command(*args):
            if args[0]=='/usr/sbin/lsof' and self.processes[52][1] == (51,0):
                if getattr(self,'scanned',False):
                    self.processes[52] = (51,(51,1),self.helper)
                self.scanned = True
            return original(*args)
        with patch.object(s,'command',command),self.assertRaisesRegex(s.Blocked,'changed during inspection'):
            recover()
        self.assertTrue(self.lock.exists() and (self.pair/s.APP).exists())

    def test_trial_reuse(self):
        self.begin()
        self.alive = True
        (self.dot/'notes').write_text('new work')
        (self.data/'work').write_text('new work')
        s.save(self.trial,44)
        with self.assertRaises(s.Blocked):
            self.recover()
        self.exe = '/fixture/unrelated'
        self.assertEqual(self.recover(),self.record['id'])
        self.assertFalse(self.trial.exists())
        s.save(self.trial,44)
        self.exe = str(self.app/s.EXE)
        self.start = int(self.trial.stat().st_birthtime*1000)+2000
        self.assertEqual(self.recover(),self.record['id'])
        self.assertTrue(self.active.exists() and self.pair.exists())
        self.assertEqual((self.dot/'notes').read_text(),'new work')
        self.assertEqual((self.data/'work').read_text(),'new work')
        self.assertEqual(self.app.stat().st_ino,self.record['nextInode'])

    def snapshot(self):
        token = str(uuid.uuid4())
        pair = self.root/('pair-'+token)
        pair.mkdir()
        self.package(pair/s.APP,'1.4.310')
        record = dict(self.record,id=token,bootstrap=True,contents=s.manifest(self.roots,pair))
        s.save(pair/'owner.json',dict(id=token,format=s.MANAGED))
        s.save(pair/'verified.json',record)
        return pair,record

    def test_transient_db_reader_during_switch(self):
        read = f'p51\0f3\0ar\0tREG\0n{self.data}/orchestration.db\0'
        scans = iter(['p5\0',read,'p5\0',read,'p5\0',read,'p5\0'])
        command = s.command
        def scan(*args):
            return next(scans) if args[0]=='/usr/sbin/lsof' else command(*args)
        with patch.object(s,'command',scan),patch.object(s.time,'sleep') as pause:
            self.begin()
            self.assertEqual(pause.call_count,3)
        self.assertIsNone(next(scans,None))

    def test_reader_does_not_mask_writer_or_stale_backup(self):
        self.fields = f'p51\0f3\0ar\0tREG\0n{self.data}/orchestration.db\0'
        wait = lambda:s.wait_for_writers(self.roots,self.app,self.record)
        with patch.object(s.time,'monotonic',side_effect=[0,31]),self.assertRaises(s.Blocked):
            wait()
        self.fields += f'f6\0au\0tREG\0n{self.dot}/notes\0'
        with patch.object(s.time,'sleep',side_effect=AssertionError),self.assertRaises(s.Blocked):
            wait()
        self.fields = self.fields.split('f6')[0]
        self.record['contents'] = s.manifest(self.roots)
        def changed(_):
            self.fields = 'p5\0'
            (self.dot/'notes').write_text('changed')
        self.record['phase']='backup'
        with s.maintenance(self.data,self.root,self.record):
            with patch.object(s.time,'sleep',changed),self.assertRaisesRegex(s.Blocked,'Data changed'):
                wait()

    def test_only_tccd_read_of_retired_executable(self):
        first,one = self.snapshot()
        exe = first/s.APP/s.EXE
        exe.parent.mkdir(parents=True)
        exe.write_bytes(b'fixture')
        s.publish_pair(self.root,one)
        second,two = self.snapshot()
        two['phase']='committed'
        saved=self.root/'saved-work-test'
        saved.mkdir()
        (saved/'notes').write_text('new work')
        path=Path('/System/Library/PrivateFrameworks/TCC.framework/Support/tccd')
        signature=f'Executable={path}\nIdentifier=com.apple.tccd\nCDHash={"a"*40}\n'
        identity=(1,(51,0),path)
        fields=f'p51\0f5\0ar\0tREG\0n{exe}\0f6\0ar\0tREG\0n{exe}\0'
        publish=lambda:s.publish_pair(self.root,dict(two))
        command = s.command
        def verified(*args):
            if args[0] != '/usr/bin/codesign':
                return command(*args)
            self.assertEqual(args,('/usr/bin/codesign','--verify','--strict','--all-architectures',
                                   '-R','=anchor apple and identifier "com.apple.tccd"',path))
        other=signature.replace('a'*40,'b'*40)
        def signed(target,arch=None):
            if target=='+51':
                return signature
            self.assertEqual(target,path)
            return (signature if arch=='arm64e' else other)+f'Format=Mach-O thin ({arch})\n'
        with patch.object(s,'process_snapshot',return_value=identity) as proc, \
                patch.object(s,'command',side_effect=verified) as verify, \
                patch.object(s,'code_display',side_effect=signed) as display:
            self.fields=fields
            self.assertRaises(s.Blocked,s.check_handles,[first])
            for invalid in [fields.replace('\0ar\0','\0au\0'),fields.replace('\0ar\0','\0aw\0'),
                            fields.replace('\0f5\0','\0ftxt\0'),
                            fields.replace(str(exe),str(first/'data/work')),fields+'f7\0ar\0tREG\0n'+str(first/'owner.json')+'\0']:
                self.fields=invalid
                self.assertRaises(s.Blocked,publish)
            self.fields=fields
            proc.return_value=(1,(51,0),self.app/'tccd')
            self.assertRaises(s.Blocked,publish)
            proc.return_value=identity
            for invalid in [signature.replace('a'*40,'c'*40),signature.replace('com.apple','other'),
                            signature.replace(str(path),'/tmp/tccd'),signature+'CDHash='+'a'*40+'\n']:
                display.side_effect=lambda target,arch=None:invalid if target=='+51' else signed(target,arch)
                self.assertRaises(s.Blocked,publish)
            display.side_effect=lambda target,arch=None:signed(target,arch).replace('thin (arm64e)','thin (x86_64)')
            self.assertRaises(s.Blocked,publish)
            display.side_effect=lambda target,arch=None:other if target=='+51' else signed(target,arch)
            self.assertTrue(s.tccd_reader(51))
            display.side_effect=signed
            verify.side_effect=subprocess.CalledProcessError(1,'codesign')
            self.assertFalse(s.tccd_reader(51))
            verify.side_effect=verified
            proc.side_effect=[identity,(1,(52,0),path)]
            self.assertFalse(s.tccd_reader(51))
            proc.side_effect=None
            self.assertTrue(first.exists())
            publish()
        self.assertEqual(list(self.root.glob('pair-*')),[second])
        self.assertNotIn('retire',s.read(self.last))
        self.assertEqual((saved/'notes').read_text(),'new work')

    def test_multigeneration(self):
        first,one = self.snapshot()
        s.publish_pair(self.root,one)
        self.fields = 'p8\0f4\0ar\0tREG\0n'+str(first/'data/work')+'\0'
        second,two = self.snapshot()
        with self.assertRaises(s.Blocked):
            s.publish_pair(self.root,two)
        self.assertTrue(first.exists() and second.exists())
        self.fields = 'p5\0'
        third,three = self.snapshot()
        s.publish_pair(self.root,three)
        self.assertEqual(list(self.root.glob('pair-*')),[third])
        self.assertNotIn('retire',s.read(self.last))

    def test_mid_data_deletion(self):
        first,one = self.snapshot()
        s.publish_pair(self.root,one)
        second,two = self.snapshot()
        def publish():
            s.publish_pair(self.root,dict(two))
        self.interrupt_delete(first,publish,'work')
        self.assertTrue((first/'owner.json').exists())
        self.assertFalse((first/'data/work').exists())
        (first/'data/work').write_text('replacement')
        with self.assertRaises(s.Blocked):
            publish()
        self.assertEqual((first/'data/work').read_text(),'replacement')
        (first/'data/work').unlink()
        publish()
        self.assertEqual(list(self.root.glob('pair-*')),[second])

    def test_interrupted_retirement(self):
        first,one = self.snapshot()
        s.publish_pair(self.root,one)
        second,two = self.snapshot()
        publish = lambda:s.publish_pair(self.root,dict(two))
        self.interrupt_delete(first,publish)
        extra = first/'unrecognized'
        extra.symlink_to(self.data)
        with self.assertRaises(s.Blocked):
            publish()
        self.assertTrue(extra.is_symlink())
        extra.unlink()
        moved = first.rename(self.root/'moved')
        first.mkdir()
        with self.assertRaises(s.Blocked):
            publish()
        self.assertTrue(first.exists())
        first.rmdir()
        moved.rename(first)
        publish()
        self.assertEqual(list(self.root.glob('pair-*')),[second])
        self.assertEqual((self.data/'work').read_text(),'original')

    def test_finder_only_at_root(self):
        first,one = self.snapshot()
        metadata = first/'.DS_Store'
        metadata.symlink_to(self.dot/'notes')
        with self.assertRaises(s.Blocked):
            s.verify_pair(first,one)
        metadata.unlink()
        metadata.write_text('finder')
        s.publish_pair(self.root,one)
        nested = first/'data/.DS_Store'
        nested.write_text('not in original manifest')
        with self.assertRaises(s.Blocked):
            s.verify_pair(first,one)
        nested.unlink()
        second,two = self.snapshot()
        s.publish_pair(self.root,two)
        self.assertEqual(list(self.root.glob('pair-*')),[second])


if __name__ == '__main__':
    unittest.main(verbosity=2)
