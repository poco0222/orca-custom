// Runs in a separate, low-priority Node process. Nothing in a downloaded tree runs before admission.
import { buildPolicy, file, sha, read, json, requireThat } from './policy.mjs'
export { buildPolicy }
import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  readdirSync,
  statfsSync,
  constants,
  unlinkSync,
  lstatSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  openSync,
  closeSync
} from 'node:fs'
import { resolve, dirname, join, basename } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'

const base = '7c936cc5dd3f0223d0841aba906aa9f738243b04'
const repo = 'https://github.com/stablyai/orca.git'
const api = 'https://api.github.com/repos/stablyai/orca'
const appName = 'Orca Custom.app'
function run(cwd, cmd, args, options = {}) {
  return execFileSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 120000,
    ...options
  })
}
const git = (dir, ...args) =>
  run(dir, '/usr/bin/git', ['-c', 'core.hooksPath=/dev/null', '-c', 'credential.helper=', ...args])
const fileList = (dir, ...args) =>
  git(dir, ...args, '-z')
    .split('\0')
    .filter(Boolean)

function storeSnapshot(dir, snapshot) {
  const dest = file(dir, '.tmp/orca-custom/snapshot.json')
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(
    dest,
    JSON.stringify({ digest: sha(snapshot), data: gzipSync(snapshot).toString('base64') })
  )
}

export function freeze(dir) {
  requireThat(git(dir, 'rev-parse', 'HEAD').trim() === base, 'Wrong base SHA')
  const names = json(join(dir, 'config/orca-custom/paths.json'))
  const changed = [
    ...fileList(dir, 'diff', 'HEAD', '--name-only'),
    ...fileList(dir, 'ls-files', '--others', '--exclude-standard')
  ].filter((p) => p !== 'docs/changes/orca-custom.md')
  requireThat(
    JSON.stringify(changed.sort()) === JSON.stringify(names),
    'Custom file list drift: review paths.json'
  )
  const tracked = new Set(fileList(dir, 'ls-files'))
  const files = names.map((name) => {
    const path = file(dir, name)
    const stat = lstatSync(path)
    requireThat(stat.isFile() && stat.nlink === 1, 'Expected a regular source file')
    const original = tracked.has(name) ? git(dir, 'show', `${base}:${name}`) : null
    const content = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(path))
    requireThat(!content.includes('\0'), 'Non-text customization')
    return { name, original, content }
  })
  storeSnapshot(dir, JSON.stringify({ base, policy: buildPolicy(dir), files }))
}

export function merge(dir, files, scratch) {
  const seen = new Set()
  for (const { name, original, content } of files) {
    const path = file(dir, name)
    requireThat(!seen.has(name.toLowerCase()), 'Duplicate path')
    seen.add(name.toLowerCase())
    if (original === null) {
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, content, { flag: 'wx' })
      continue
    }
    requireThat(lstatSync(path).isFile() && lstatSync(path).nlink === 1, 'Upstream path changed')
    const old = join(scratch, 'original')
    const local = join(scratch, 'custom')
    writeFileSync(old, original)
    writeFileSync(local, content)
    let merged
    try {
      merged = git(dir, 'merge-file', '-p', '--', path, old, local)
    } catch {
      throw new Error(`Upstream conflict: ${name}`)
    }
    writeFileSync(path, merged)
  }
}

export function version(value) {
  requireThat(
    typeof value === 'string' &&
      /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/.test(value),
    'Invalid stable release version'
  )
  return value
}
function newer(a, b) {
  const compare = version(a)
    .split('.')
    .map((n, i) => Number(n) - Number(version(b).split('.')[i]))
  return (compare.find((n) => n !== 0) ?? 0) > 0
}
async function get(path) {
  const response = await fetch(api + path, {
    headers: { 'user-agent': 'Orca-Custom' },
    signal: AbortSignal.timeout(30000),
    redirect: 'error'
  })
  if (response.status === 403 || response.status === 429) {
    if (path === '/releases/latest') {
      const response = await fetch('https://github.com/stablyai/orca/releases/latest', {
        redirect: 'manual',
        signal: AbortSignal.timeout(30000)
      })
      const prefix = 'https://github.com/stablyai/orca/releases/tag/'
      const link = response.headers.get('location')
      requireThat(
        response.status === 302 && link?.startsWith(prefix),
        'Unexpected stable release redirect'
      )
      return { tag_name: link.slice(prefix.length), draft: false, prerelease: false }
    }
    const tag = `refs/tags/${path.slice('/commits/'.length)}`
    const rows = git(process.cwd(), 'ls-remote', '--tags', repo, tag, `${tag}^{}`)
      .trim()
      .split('\n')
    const refs = new Map(rows.map((row) => row.split('\t').toReversed()))
    return { sha: refs.get(`${tag}^{}`) ?? refs.get(tag) }
  }
  requireThat(response.ok, `GitHub HTTP ${response.status}`)
  return response.json()
}
export async function latest(request = get) {
  const r = await request('/releases/latest')
  requireThat(
    r.draft === false && r.prerelease === false && r.tag_name?.startsWith('v'),
    'Not a stable release'
  )
  const target = version(r.tag_name.slice(1))
  const { sha: commit } = await request(`/commits/${r.tag_name}`)
  requireThat(/^[0-9a-f]{40}$/.test(commit), 'Invalid tag commit')
  return { version: target, commit }
}

export function verify(app, target) {
  const plist = join(app, 'Contents/Info.plist')
  const readKey = (key) =>
    run(app, '/usr/libexec/PlistBuddy', ['-c', `Print :${key}`, plist]).trim()
  requireThat(
    realpathSync(app) === app &&
      basename(app) === appName &&
      readKey('CFBundleIdentifier') === 'com.orca-custom.app' &&
      readKey('CFBundleExecutable') === 'Orca Custom' &&
      readKey('CFBundleShortVersionString') === target &&
      readKey('CFBundleURLTypes:0:CFBundleURLSchemes:0') === 'orca-custom',
    'Invalid custom package identity'
  )
  requireThat(
    run(app, '/usr/bin/lipo', ['-archs', 'Contents/MacOS/Orca Custom']).trim() === 'arm64',
    'Invalid architecture'
  )
  run(app, '/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
  const details = spawnSync('/usr/bin/codesign', ['-dv', app], { encoding: 'utf8', timeout: 30000 })
  requireThat(
    details.status === 0 && /^Signature=adhoc$/m.test(details.stderr),
    'Expected ad hoc signature'
  )
  for (const [path, suffix] of [
    ['Resources/Orca Computer Use.app', '.computer-use'],
    ['Resources/Orca Menu Bar.app', '.menu-bar'],
    ['Helpers/Orca Agents.app', '']
  ]) {
    const id = run(app, '/usr/libexec/PlistBuddy', [
      '-c',
      'Print :CFBundleIdentifier',
      join(app, 'Contents', path, 'Contents/Info.plist')
    ]).trim()
    requireThat(id === `com.orca-custom.app${suffix}`, 'Invalid helper identity')
  }
  requireThat(
    !existsSync(join(app, 'Contents/Resources/app-update.yml')) &&
      !existsSync(join(app, 'Contents/Resources/orca_shipit_scheduling.node')),
    'Unexpected native feed'
  )
  for (const resource of [
    'app.asar',
    'bin/orca',
    'orca-custom/snapshot.json',
    'orca-custom/update.mjs',
    'orca-custom/policy.mjs',
    'orca-custom/install.py'
  ]) {
    requireThat(
      lstatSync(join(app, 'Contents/Resources', resource)).isFile(),
      `Missing ${resource}`
    )
  }
}
function fingerprint(app) {
  const contents = join(app, 'Contents')
  return sha(
    [
      'MacOS/Orca Custom',
      'Info.plist',
      'Resources/app.asar',
      'Resources/orca-custom/snapshot.json',
      'Resources/orca-custom/update.mjs',
      'Resources/orca-custom/install.py',
      'Resources/orca-custom/policy.mjs',
      '_CodeSignature/CodeResources'
    ]
      .map((name) => {
        const path = join(contents, name)
        requireThat(realpathSync(path) === path && lstatSync(path).isFile(), 'Unsafe bundle path')
        return sha(readFileSync(path))
      })
      .join('')
  )
}

function ready(root, current) {
  const path = file(root, 'ready.json')
  if (!existsSync(path)) {
    return { phase: 'current' }
  }
  const { version: target, commit, digest } = json(path)
  if (!newer(target, current)) {
    return { phase: 'current' }
  }
  const app = join(file(root, target), appName)
  if (!lstatSync(app, { throwIfNoEntry: false })) {
    return { phase: 'current' }
  }
  requireThat(realpathSync(app) === app, 'Unsafe candidate path')
  requireThat(
    digest === fingerprint(app) &&
      /^[0-9a-f]{40}$/.test(commit) &&
      read(file(root, `${target}.sha`)) === commit,
    'Candidate signature changed'
  )
  verify(app, target)
  return { phase: 'ready', version: target, commit, digest }
}

export function publish(root, source, release, validate = verify) {
  const target = version(release.version)
  const dest = file(root, target)
  validate(source, target)
  const digest = fingerprint(source)
  const tmp = mkdtempSync(join(root, '.publish-'))
  try {
    const pointer = join(tmp, 'ready.json')
    writeFileSync(pointer, JSON.stringify({ ...release, digest }), { flag: 'wx' })
    mkdirSync(dest, { recursive: true, mode: 0o700 })
    const app = join(dest, appName)
    requireThat(!lstatSync(app, { throwIfNoEntry: false }), 'Candidate already exists')
    // Moving a previous candidate out of Finder may leave other user files in this directory.
    const receipt = file(dest, '.orca-candidate.json')
    const record = JSON.stringify({ version: target, commit: release.commit, digest })
    if (existsSync(receipt)) {
      requireThat(
        read(receipt) === record ||
          (json(receipt).commit === release.commit && json(receipt).version === target),
        'Unknown candidate receipt'
      )
      unlinkSync(receipt)
    }
    writeFileSync(receipt, record, { flag: 'wx', mode: 0o600 })
    renameSync(source, app)
    renameSync(pointer, file(root, 'ready.json'))
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  return { phase: 'ready', version: target, digest }
}

function stage(name) {
  process.stderr.write(`stage:${name}\n`)
}

export function requireSpace(root, space = statfsSync(root)) {
  requireThat(
    space.bavail * space.bsize >= 12 * 1024 ** 3,
    'Insufficient space to build Orca Custom (12 GiB minimum)'
  )
}

function build(root, release, scratch, tools) {
  requireSpace(root)
  stage('fetch')
  requireThat(process.versions.node.split('.')[0] === '24', 'Node 24 required')
  const dir = join(scratch, 'source')
  const tag = `v${release.version}`
  git(scratch, 'clone', '--depth=1', '--single-branch', '--branch', tag, '--', repo, dir)
  requireThat(
    git(dir, 'rev-parse', 'HEAD').trim() === release.commit &&
      git(dir, 'rev-parse', `refs/tags/${tag}^{commit}`).trim() === release.commit &&
      json(file(dir, 'package.json')).version === release.version,
    'Release identity mismatch'
  )
  stage('merge')
  const original = readFileSync(join(import.meta.dirname, 'snapshot.json'))
  const frozen = JSON.parse(original.toString('utf8'))
  const bytes = gunzipSync(Buffer.from(frozen.data, 'base64'), {
    maxOutputLength: 100 * 1024 * 1024
  })
  requireThat(sha(bytes) === frozen.digest, 'Snapshot integrity failure')
  const snapshot = JSON.parse(bytes)
  requireThat(snapshot.base === base, 'Snapshot base mismatch')
  merge(dir, snapshot.files, scratch)
  requireThat(
    buildPolicy(dir) === snapshot.policy,
    'Build inputs changed. Review the toolchain and dependencies.'
  )
  const snapshotPath = file(dir, '.tmp/orca-custom/snapshot.json')
  mkdirSync(dirname(snapshotPath), { recursive: true })
  writeFileSync(snapshotPath, original, { flag: 'wx' })
  const rust = join(tools, 'build-tools/rust/1.100.1')
  const bin = join(scratch, 'bin')
  const home = file(root, 'build-home')
  const cache = file(home, '.cache')
  const temp = join(scratch, 'tmp')
  for (const p of [bin, home, cache, temp]) {
    mkdirSync(p, { recursive: true, mode: 0o700 })
  }
  const env = {
    HOME: home,
    TMPDIR: temp,
    // node-gyp emits unquoted include paths in Makefiles under Application Support.
    npm_package_config_node_gyp_devdir: join(temp, 'node-gyp'),
    COREPACK_HOME: file(home, 'corepack'),
    XDG_CACHE_HOME: cache,
    PATH: [
      bin,
      dirname(process.execPath),
      join(tools, 'runtimes/bun/1.4.4/bin'),
      join(rust, 'cargo/bin'),
      '/usr/bin',
      '/bin',
      '/usr/sbin',
      '/sbin'
    ].join(':'),
    RUSTUP_HOME: join(rust, 'rustup'),
    CARGO_HOME: join(home, 'cargo'),
    ELECTRON_BUILDER_CACHE: join(cache, 'electron-builder'),
    CLANG_MODULE_CACHE_PATH: join(cache, 'clang'),
    SWIFTPM_MODULECACHE_OVERRIDE: join(cache, 'swift'),
    LANG: 'en_US.UTF-8',
    ORCA_BACKGROUND_LAUNCH: '1',
    ORCA_CUSTOM_BUILD: '1',
    CSC_IDENTITY_AUTO_DISCOVERY: 'false',
    CSC_NAME: '-',
    HUSKY: '0',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_OPTIONAL_LOCKS: '0'
  }
  const log = openSync(
    file(scratch, 'build.log'),
    constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY,
    0o600
  )
  try {
    const step = (cmd, ...args) =>
      run(dir, cmd, args, { env, stdio: ['ignore', log, log], timeout: 3600000 })
    stage('dependencies')
    step('corepack', 'enable', '--install-directory', bin, 'pnpm')
    step('pnpm', 'install', '--frozen-lockfile')
    step('pnpm', '-C', 'mobile', 'install', '--frozen-lockfile')
    stage('check')
    step('pnpm', 'check:changed', '--base=HEAD')
    stage('build')
    step('pnpm', 'build')
    stage('package')
    step('pnpm', 'ensure:electron-runtime')
    step(
      'pnpm',
      'exec',
      'electron-builder',
      '--config',
      'config/orca-custom/package.cjs',
      '--mac',
      'dir',
      '--arm64',
      '--publish',
      'never'
    )
  } finally {
    closeSync(log)
  }
  stage('verify')
  const app = join(dir, 'dist/mac-arm64', appName)
  const embedded = join(app, 'Contents/Resources/orca-custom')
  for (const name of ['snapshot.json', 'update.mjs', 'install.py', 'policy.mjs']) {
    requireThat(
      read(join(embedded, name)) === read(join(import.meta.dirname, name)),
      'Custom payload mismatch'
    )
  }
  return publish(root, app, release)
}

function cleanScratch(root) {
  for (const name of readdirSync(root)) {
    if (!/^\.build-[a-zA-Z0-9]{6}$/.test(name)) {
      continue
    }
    const dir = file(root, name)
    const owner = file(dir, '.owner')
    if (!existsSync(owner)) {
      continue
    }
    const pid = Number(read(owner).match(/^orca-custom-build-v1:(\d+)$/)?.[1])
    if (!Number.isSafeInteger(pid) || pid <= 1 || lstatSync(dir).uid !== process.getuid()) {
      continue
    }
    try {
      process.kill(-pid, 0)
    } catch (error) {
      if (error.code === 'ESRCH') {
        rmSync(dir, { recursive: true })
      }
    }
  }
}

// An OS lock on a dedicated file expires on crash. Never reap a PID or remove a stale directory.
export function withBuildLock(root, task) {
  const path = file(root, 'build-lock.sqlite')
  const stat = lstatSync(path, { throwIfNoEntry: false })
  requireThat(!stat || (stat.isFile() && stat.nlink === 1), 'Unsafe build lock')
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(path)
  try {
    db.exec('PRAGMA journal_mode=MEMORY; BEGIN EXCLUSIVE')
    return task()
  } finally {
    db.close()
  }
}

export async function update(
  action,
  root,
  current,
  expected,
  tools,
  getRelease = latest,
  prepare = build,
  legacy
) {
  version(current)
  requireThat(
    ['ready', 'check', 'background', 'prepare', 'automatic', 'clean'].includes(action),
    'Invalid action'
  )
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const owner = lstatSync(root)
  requireThat(
    realpathSync(root) === root &&
      owner.isDirectory() &&
      owner.uid === process.getuid() &&
      !(owner.mode & 0o077),
    'Unsafe update directory'
  )
  requireThat(
    !existsSync(file(root, 'active.json')),
    'Finish the pending update before preparing another'
  )
  if (action === 'clean') {
    return withBuildLock(root, () => {
      cleanScratch(root)
      return { phase: 'current' }
    })
  }
  const previous = ready(root, current)
  if (action === 'ready') {
    return previous
  }
  const release = await getRelease()
  if (!newer(release.version, current)) {
    return previous
  }
  if (previous.version === release.version) {
    requireThat(previous.commit === release.commit, 'Release tag moved')
  }
  if (previous.version && !newer(release.version, previous.version)) {
    return previous
  }
  const pin = file(root, `${release.version}.sha`)
  if (legacy && existsSync(legacy)) {
    requireThat(realpathSync(legacy) === legacy, 'Unsafe legacy update directory')
    const old = file(legacy, `${release.version}.sha`)
    if (existsSync(old)) {
      const info = lstatSync(old)
      requireThat(
        info.isFile() &&
          info.nlink === 1 &&
          info.uid === process.getuid() &&
          info.size === 40 &&
          read(old) === release.commit,
        'Legacy release tag moved'
      )
    }
  }
  if (!existsSync(pin)) {
    writeFileSync(pin, release.commit, { flag: 'wx' })
  }
  requireThat(read(pin) === release.commit, 'Release tag moved')
  const failure = file(root, `${release.version}.failed.json`)
  function remembered() {
    if (!existsSync(failure)) {
      return
    }
    const record = json(failure)
    if (record.commit === release.commit) {
      return {
        phase: 'error',
        message: record.message,
        version: previous.version,
        digest: previous.digest,
        quiet: true
      }
    }
  }
  if (action === 'check' || action === 'background') {
    return (
      (action === 'background' && remembered()) || { phase: 'available', version: release.version }
    )
  }
  requireThat(release.version === expected, 'New stable release detected. Check again.')
  return withBuildLock(root, () => {
    const existing = ready(root, current)
    if (existing.version && !newer(release.version, existing.version)) {
      return existing
    }
    const dir = file(root, release.version)
    const receipt = file(dir, '.orca-candidate.json')
    const orphan = join(dir, appName)
    if (existsSync(receipt) && existsSync(orphan)) {
      const saved = json(receipt)
      requireThat(
        saved.version === release.version &&
          saved.commit === release.commit &&
          saved.digest === fingerprint(orphan),
        'Candidate changed'
      )
      verify(orphan, release.version)
      const next = file(root, `.next-${process.pid}`)
      writeFileSync(next, JSON.stringify(saved), { flag: 'wx' })
      renameSync(next, file(root, 'ready.json'))
      return ready(root, current)
    }
    const blocked = action === 'automatic' && remembered()
    if (blocked) {
      return blocked
    }
    requireThat(!existsSync(file(root, 'active.json')), 'Installation in progress')
    cleanScratch(root)
    const scratch = mkdtempSync(join(root, '.build-'))
    writeFileSync(join(scratch, '.owner'), `orca-custom-build-v1:${process.pid}`, { flag: 'wx' })
    try {
      const result = prepare(root, release, scratch, tools)
      if (existsSync(failure)) {
        unlinkSync(failure)
      }
      return result
    } catch (error) {
      const pending = join(root, `.failure-${basename(scratch)}`)
      writeFileSync(
        pending,
        JSON.stringify({
          ...release,
          format: 'orca-custom-build-v1',
          message: error.message.split('\n')[0].slice(0, 300)
        }),
        { flag: 'wx', mode: 0o600 }
      )
      renameSync(pending, failure)
      throw error
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  })
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  try {
    if (process.argv[2] === 'snapshot') {
      freeze(process.cwd())
    } else {
      const [action, root, current, expected, tools, legacy] = process.argv.slice(2)
      console.log(
        JSON.stringify(await update(action, root, current, expected, tools, latest, build, legacy))
      )
    }
  } catch (error) {
    console.error(error.message.split('\n')[0])
    process.exitCode = 1
  }
}
