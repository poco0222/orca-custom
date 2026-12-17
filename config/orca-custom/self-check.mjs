import assert from 'node:assert/strict'
import {
  chmodSync,
  realpathSync,
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  mkdirSync,
  symlinkSync
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { generateKeyPairSync, hash, sign } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { spawnSync, execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import {
  merge,
  authenticate,
  github,
  version,
  withBuildLock,
  update,
  requireSpace
} from './update.mjs'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'orca-custom-check-')))
try {
  assert.throws(() => requireSpace(root, { bavail: 1, bsize: 4096 }), /Insufficient/)
  const tree = join(root, 'source')
  mkdirSync(tree)
  const name = 'main.ts'
  const change = { name, original: 'first\nkeep\nlast\n', content: 'custom\nkeep\nlast\n' }
  const path = join(tree, name)
  writeFileSync(path, 'first\nkeep\nupstream\n')
  merge(tree, [change, { name: 'new/theme.ts', original: null, content: 'style' }], root)
  assert.equal(readFileSync(path, 'utf8'), 'custom\nkeep\nupstream\n')
  assert.equal(readFileSync(join(tree, 'new/theme.ts'), 'utf8'), 'style')
  writeFileSync(path, 'conflict\nkeep\nlast\n')
  assert.throws(() => merge(tree, [change], root), /conflict/)
  assert.equal(readFileSync(path, 'utf8'), 'conflict\nkeep\nlast\n')
  assert.throws(() => merge(tree, [{ ...change, original: null }], root), /EEXIST/)
  symlinkSync(root, join(tree, 'link'))
  for (const unsafe of ['../path', '/tmp/path', '.git/config', 'link/file']) {
    assert.throws(
      () => merge(tree, [{ ...change, name: unsafe, original: null }], root),
      /Unsafe|symlink/
    )
  }
  const media = Buffer.from([0, 255, 1])
  const deletion = {
    name: 'demo.webp',
    deletedBlob: hash('sha1', Buffer.concat([Buffer.from('blob 3\0'), media])),
    mode: '100644'
  }
  const demo = join(tree, deletion.name)
  writeFileSync(demo, 'changed')
  assert.throws(() => merge(tree, [deletion], root), /deletion conflict/)
  assert.equal(readFileSync(demo, 'utf8'), 'changed')
  writeFileSync(demo, media)
  chmodSync(demo, 0o755)
  assert.throws(() => merge(tree, [deletion], root), /deletion conflict/)
  chmodSync(demo, 0o644)
  for (const unsafe of ['../demo.webp', 'link/demo.webp', 'config/patches/other@1.patch']) {
    assert.throws(() => merge(tree, [{ ...deletion, name: unsafe }], root), /Unsafe|symlink/)
  }
  merge(tree, [deletion], root)
  assert.throws(() => readFileSync(demo), { code: 'ENOENT' })
  for (const invalid of ['../1.2.3', '1.2.3-rc', '01.2.3', '1.2.3\n']) {
    assert.throws(() => version(invalid))
  }
  const lockScript = `
    import {withBuildLock} from '${new URL('./update.mjs', import.meta.url)}'
    await withBuildLock(process.argv[1],()=>process.exit(23))
  `
  const contender = () =>
    spawnSync(process.execPath, ['--input-type=module', '-e', lockScript, root], {
      encoding: 'utf8'
    })
  await withBuildLock(root, async () => {
    await Promise.resolve()
    assert.match(contender().stderr, /database is locked/)
  })
  assert.equal(contender().status, 23)
  await withBuildLock(root, () => assert.equal(contender().status, 1))
  const immediate = Promise.withResolvers()
  await withBuildLock(root, async () => {
    immediate.resolve(update('ready', root))
    await assert.rejects(
      withBuildLock(root, () => assert.fail('lock bypassed'), 1),
      /locked/
    )
  })
  assert.deepEqual(await immediate.promise, { phase: 'current' })
  let calls = 0
  await assert.rejects(
    withBuildLock(
      root,
      () => {
        calls++
        throw Object.assign(new Error('task failed'), { errcode: 5 })
      },
      500
    ),
    /task failed/
  )
  assert.equal(calls, 1)
  const abandoned = join(root, '.build-abcdef')
  const unrelated = join(root, '.build-fedcba')
  mkdirSync(abandoned)
  writeFileSync(join(abandoned, '.owner'), 'orca-custom-build-v1:999999')
  mkdirSync(unrelated)
  writeFileSync(join(unrelated, '.owner'), 'personal')
  await update('clean', root)
  assert.throws(() => readFileSync(join(abandoned, '.owner')), /ENOENT/)
  assert.equal(readFileSync(join(unrelated, '.owner'), 'utf8'), 'personal')
  await assert.rejects(update('check', root), /not configured/)
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const bytes = Buffer.from(JSON.stringify({ base: 'a'.repeat(40) }))
  const current = {
    repository: 'example/custom',
    private: true,
    key: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    protocol: 1,
    serial: 4,
    version: '1.4.310',
    base: 'a'.repeat(40),
    snapshot: hash('sha256', bytes),
    commit: 'b'.repeat(40)
  }
  const release = { ...current, serial: 5, commit: 'c'.repeat(40) }
  const controls = join(root, 'controls')
  mkdirSync(controls)
  for (const name of ['update.mjs', 'policy.mjs']) {
    writeFileSync(join(controls, name), readFileSync(join(import.meta.dirname, name)))
  }
  writeFileSync(join(controls, 'install.py'), "print('a'*64)")
  const fixture = await import(pathToFileURL(join(controls, 'update.mjs')).href)
  const pkg = join(root, 'Orca Custom.app')
  const embedded = join(pkg, 'Contents/Resources/orca-custom')
  mkdirSync(embedded, { recursive: true })
  writeFileSync(join(embedded, 'release.json'), JSON.stringify(release))
  writeFileSync(
    join(embedded, 'snapshot.json'),
    JSON.stringify({ data: gzipSync(bytes).toString('base64'), digest: release.snapshot })
  )
  const zip = join(root, 'fixture.zip')
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--norsrc', '--keepParent', pkg, zip])
  const body = readFileSync(zip)
  const m = { release, digest: 'a'.repeat(64), sha256: hash('sha256', body), size: body.length }
  function signed(fields) {
    const payload = JSON.stringify({ ...m, ...fields })
    return { payload, signature: sign(null, Buffer.from(payload), privateKey).toString('base64') }
  }
  let envelope = signed({})
  assert.deepEqual(authenticate(envelope, current), m)
  assert.throws(
    () => authenticate({ ...envelope, payload: `${envelope.payload} ` }, current),
    /signature/
  )
  for (const change of [
    { serial: 4 },
    { serial: 3 },
    { version: '1.4.309' },
    { base: 'e'.repeat(40) },
    { repository: 'stablyai/orca' },
    { protocol: 2 }
  ]) {
    assert.throws(() => authenticate(signed({ release: { ...release, ...change } }), current))
  }
  assert.equal(
    authenticate(
      signed({ release: { ...release, version: '1.4.311', base: 'e'.repeat(40) } }),
      current
    ).release.version,
    '1.4.311'
  )
  let hops = 0
  await github(current.repository, '/releases/assets/1', 'test', async (url, options) => {
    if (hops++ === 0) {
      assert.equal(options.headers.authorization, 'Bearer test')
      return Response.redirect('https://release-assets.githubusercontent.com/fixture', 302)
    }
    assert.equal(options.headers, undefined)
    assert.equal(options.redirect, 'error')
    return new Response('ok')
  })
  assert.equal(hops, 2)
  await assert.rejects(
    github(current.repository, '/releases/assets/1', 'test', async () =>
      Response.redirect('https://example.com/', 302)
    )
  )
  const id = '1.4.310-r5'
  let payload = Buffer.alloc(body.length)
  const request = async (path) => {
    if (path === '/releases/latest') {
      return Response.json({
        tag_name: `orca-custom/v${id}`,
        draft: false,
        prerelease: false,
        assets: ['manifest.json', 'Orca-Custom-arm64.zip'].map((name, i) => ({
          name,
          state: 'uploaded',
          id: i + 1
        }))
      })
    }
    if (path === '/releases/assets/1') {
      return Response.json(envelope)
    }
    assert.equal(path, '/releases/assets/2')
    return new Response(payload)
  }
  const attempt = (action) => fixture.update(action, root, current, id, request)
  assert.equal((await attempt('check')).version, id)
  await assert.rejects(attempt('automatic'), /checksum/)
  assert.equal((await attempt('background')).quiet, true)
  assert.equal((await attempt('automatic')).phase, 'error')
  assert.equal((await attempt('ready')).phase, 'current')
  payload = body
  envelope = signed({ digest: 'd'.repeat(64) })
  await assert.rejects(attempt('prepare'), /reused/)
  envelope = signed({})
  assert.equal((await attempt('prepare')).phase, 'ready')
  assert.equal((await attempt('ready')).digest, m.digest)
  writeFileSync(join(controls, 'release.json'), JSON.stringify(current))
  const probe = join(root, 'security-probe.cjs')
  const log = join(root, 'security.json')
  writeFileSync(
    probe,
    `
    const os=require('node:os'), cp=require('node:child_process')
    const exec=cp.execFileSync
    os.userInfo=()=>({homedir:'/fixture/login'})
    cp.execFileSync=(cmd,args,options)=>{
      if(cmd!=='/usr/bin/security') return exec(cmd,args,options)
      return exec(process.execPath,['-e', "require('node:fs').writeFileSync('security.json',JSON.stringify([process.env.HOME,...process.argv.slice(1)]));process.stdout.write('fixture-only')",...args],options)
    }
    require('node:module').syncBuiltinESMExports()
    global.fetch=async(url,{headers})=>{
      if(headers.authorization!=='Bearer fixture-only')throw Error('no synthetic token')
      if(url.endsWith('/releases/latest'))return Response.json({draft:false,prerelease:false,tag_name:'orca-custom/v1.4.310-r5',
        assets:[{id:1,state:'uploaded',name:'manifest.json'},{id:2,state:'uploaded',name:'Orca-Custom-arm64.zip'}]})
      if(url.endsWith('/releases/assets/1'))return Response.json(JSON.parse(require('node:fs').readFileSync(process.env.HOME+'/ready.json')).envelope)
      throw Error('no network')
    }
  `
  )
  const privateCheck = spawnSync(
    process.execPath,
    ['--require', probe, join(controls, 'update.mjs'), 'check', root, current.version],
    { env: { HOME: root }, encoding: 'utf8' }
  )
  assert.equal(privateCheck.status, 0, privateCheck.stderr)
  assert.equal(JSON.parse(privateCheck.stdout).phase, 'ready')
  assert(
    !privateCheck.stdout.includes('fixture-only') && !privateCheck.stderr.includes('fixture-only')
  )
  assert.deepEqual(JSON.parse(readFileSync(log, 'utf8')), [
    root,
    'find-generic-password',
    '-s',
    'Orca Custom Releases',
    '-a',
    current.repository,
    '-w',
    '/fixture/login/Library/Keychains/login.keychain-db'
  ])
  const handoff = () =>
    spawnSync(process.execPath, [join(controls, 'update.mjs'), 'handoff', root, current.version], {
      encoding: 'utf8'
    })
  assert.deepEqual(JSON.parse(handoff().stdout), { phase: 'ready', version: id, digest: m.digest })
  const receipt = join(root, 'ready.json')
  const original = readFileSync(receipt, 'utf8')
  writeFileSync(receipt, original.replace(envelope.signature, 'x'.repeat(88)))
  assert.equal(handoff().status, 1)
  writeFileSync(receipt, original)
  await assert.rejects(update('ready', root, current), /install.py/)
  const dir = join(root, id)
  for (const broken of [
    '{',
    JSON.stringify({
      ...JSON.parse(original),
      envelope: signed({ release: { ...current, serial: 2 } })
    }),
    JSON.stringify({
      ...JSON.parse(original),
      envelope: signed({ release: { ...release, repository: 'another/custom' } })
    })
  ]) {
    writeFileSync(receipt, broken)
    assert.equal(handoff().status, 1)
    assert.equal((await attempt('check')).phase, 'available')
    assert.equal((await attempt('prepare')).phase, 'ready')
    assert.equal(handoff().status, 0)
  }
  const damaged = join(dir, 'Orca Custom.app/Contents/Resources/orca-custom/release.json')
  writeFileSync(damaged, '{}')
  assert.equal(handoff().status, 1)
  assert.equal((await attempt('check')).phase, 'available')
  assert.equal((await attempt('prepare')).phase, 'ready')
  assert.equal(handoff().status, 0)
  const lockPin = join(root, 'release-5.sha')
  const oldPin = readFileSync(lockPin)
  writeFileSync(lockPin, '0'.repeat(64))
  assert.equal(handoff().status, 1)
  await assert.rejects(attempt('prepare'), /reused/)
  writeFileSync(lockPin, oldPin)
  const marker = join(dir, 'keep')
  writeFileSync(marker, 'personal')
  rmSync(join(dir, 'Orca Custom.app'), { recursive: true })
  assert.equal((await attempt('ready')).phase, 'current')
  assert.equal((await attempt('prepare')).phase, 'ready')
  assert.equal(readFileSync(marker, 'utf8'), 'personal')
  writeFileSync(join(root, 'active.json'), '{}')
  await assert.rejects(attempt('prepare'), /pending/)
  console.log(
    'PASS containment, conflict, lock, signed channel, same/cross version, redirect, ZIP, retry and active transaction'
  )
} finally {
  rmSync(root, { recursive: true, force: true })
}
