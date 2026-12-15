import assert from 'node:assert/strict'
import {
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
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { merge, latest, publish, version, withBuildLock, update, requireSpace } from './update.mjs'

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
  for (const invalid of ['../1.2.3', '1.2.3-rc', '01.2.3', '1.2.3\n']) {
    assert.throws(() => version(invalid))
  }
  const release = { tag_name: 'v1.4.310', draft: false, prerelease: false }
  const ref = { sha: 'b'.repeat(40) }
  const candidate = await latest(async (route) => (route === '/releases/latest' ? release : ref))
  assert.deepEqual(candidate, { version: '1.4.310', commit: ref.sha })
  await assert.rejects(
    latest(async () => ({ ...release, prerelease: true })),
    /stable/
  )
  await assert.rejects(
    latest(async (route) => (route === '/releases/latest' ? release : { sha: 'main' })),
    /commit/
  )
  const lockScript = `
    import {withBuildLock} from '${new URL('./update.mjs', import.meta.url)}'
    withBuildLock(process.argv[1],()=>process.exit(23))
  `
  const contender = () =>
    spawnSync(process.execPath, ['--input-type=module', '-e', lockScript, root], {
      encoding: 'utf8'
    })
  withBuildLock(root, () => assert.match(contender().stderr, /database is locked/))
  assert.equal(contender().status, 23)
  withBuildLock(root, () => assert.equal(contender().status, 1))

  const legacy = join(root, 'legacy')
  mkdirSync(legacy)
  const pin = join(legacy, `${candidate.version}.sha`)
  writeFileSync(pin, 'a'.repeat(40))
  const legacyCheck = () =>
    update('check', root, '1.4.309', '', '', async () => candidate, undefined, legacy)
  await assert.rejects(legacyCheck(), /Legacy release tag moved/)
  writeFileSync(pin, candidate.commit)
  assert.equal((await legacyCheck()).phase, 'available')
  assert.equal(readFileSync(pin, 'utf8'), candidate.commit)
  const abandoned = join(root, '.build-abcdef')
  const unrelated = join(root, '.build-fedcba')
  mkdirSync(abandoned)
  writeFileSync(join(abandoned, '.owner'), 'orca-custom-build-v1:999999')
  await update('clean', root, '1.4.309')
  assert.throws(() => readFileSync(join(abandoned, '.owner')), /ENOENT/)
  mkdirSync(unrelated)
  writeFileSync(join(unrelated, '.owner'), 'personal')
  await update('clean', root, '1.4.309')
  assert.equal(readFileSync(join(unrelated, '.owner'), 'utf8'), 'personal')
  console.log('Verified legacy pin and scoped cancellation cleanup passed.')
  let releaseToBuild = candidate
  let builds = 0
  const attempt = (action) =>
    update(
      action,
      root,
      '1.4.309',
      releaseToBuild.version,
      '',
      async () => releaseToBuild,
      () => {
        builds++
        throw new Error('Synthetic build error')
      }
    )
  await assert.rejects(attempt('automatic'), /Synthetic/)
  assert.equal((await attempt('background')).quiet, true)
  assert.equal((await attempt('automatic')).phase, 'error')
  assert.equal(builds, 1)
  assert.equal((await attempt('check')).phase, 'available')
  await assert.rejects(attempt('prepare'), /Synthetic/)
  assert.equal(builds, 2)
  releaseToBuild = { version: '1.4.311', commit: 'c'.repeat(40) }
  assert.equal((await attempt('background')).phase, 'available')
  await assert.rejects(attempt('automatic'), /Synthetic/)
  assert.equal(builds, 3)
  releaseToBuild = { ...releaseToBuild, commit: 'd'.repeat(40) }
  await assert.rejects(attempt('automatic'), /tag moved/)
  const pkg = join(root, 'Orca Custom.app')
  const create = () => {
    mkdirSync(join(pkg, 'Contents/MacOS'), { recursive: true })
    writeFileSync(join(pkg, 'Contents/MacOS/Orca Custom'), 'app')
  }
  create()
  const controls = join(root, 'controls')
  mkdirSync(controls)
  for (const name of ['update.mjs', 'policy.mjs']) {
    writeFileSync(join(controls, name), readFileSync(join(import.meta.dirname, name)))
  }
  writeFileSync(join(controls, 'install.py'), "print('a' * 64)")
  const fixture = await import(pathToFileURL(join(controls, 'update.mjs')).href)
  const publishFixture = () => fixture.publish(root, pkg, candidate)
  publishFixture()
  assert.equal((await fixture.update('ready', root, '1.4.309')).phase, 'ready')
  await assert.rejects(update('ready', root, '1.4.309'), /install.py/)
  const before = readFileSync(join(root, 'ready.json'), 'utf8')
  create()
  assert.throws(
    () => publish(root, pkg, { ...candidate, version: '1.4.311' }, () => {}),
    /install.py/
  )
  assert.equal(readFileSync(join(root, 'ready.json'), 'utf8'), before)
  assert.equal(
    readFileSync(
      join(root, candidate.version, 'Orca Custom.app/Contents/MacOS/Orca Custom'),
      'utf8'
    ),
    'app'
  )
  const dir = join(root, candidate.version)
  const marker = join(dir, 'keep')
  writeFileSync(marker, 'user file')
  rmSync(join(dir, 'Orca Custom.app'), { recursive: true })
  assert.equal((await update('ready', root, '1.4.309')).phase, 'current')
  publishFixture()
  assert.equal(readFileSync(marker, 'utf8'), 'user file')
  console.log(
    'Live and crashed locks, suppressed repeat, manual retry, newer tag, moved candidate and user files passed.'
  )
  console.log(
    'Release validation, three-way replay, conflicts, path containment and candidate retention passed.'
  )
} finally {
  rmSync(root, { recursive: true, force: true })
}
