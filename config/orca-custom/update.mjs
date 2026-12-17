// Runs in a separate, low-priority Node process. Nothing in a downloaded tree runs before admission.
import { buildPolicy, file, sha, read, json, requireThat } from './policy.mjs'
export { buildPolicy }
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  readdirSync,
  statfsSync,
  createWriteStream,
  unlinkSync,
  lstatSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync
} from 'node:fs'
import { dirname, join, basename } from 'node:path'
import { gzipSync, gunzipSync } from 'node:zlib'
import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto'
import { userInfo } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { pipeline } from 'node:stream/promises'

const base = '5ab18171c12851e0b51cde5a23745be43c55a80e'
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
    ...fileList(dir, 'diff', 'HEAD', '--no-renames', '--name-only'),
    ...fileList(dir, 'ls-files', '--others', '--exclude-standard')
  ].filter((p) => p !== 'docs/changes/orca-custom.md')
  requireThat(
    JSON.stringify(changed.sort()) === JSON.stringify(names),
    'Custom file list drift: review paths.json'
  )
  const tracked = new Set(fileList(dir, 'ls-files'))
  const deleted = new Map()
  const diff = fileList(
    dir,
    'diff',
    'HEAD',
    '--raw',
    '--no-renames',
    '--no-abbrev',
    '--diff-filter=D'
  )
  for (let i = 0; i < diff.length; i += 2) {
    const [mode, , deletedBlob] = diff[i].slice(1).split(' ')
    requireThat(['100644', '100755'].includes(mode), 'Expected a regular deleted file')
    deleted.set(diff[i + 1], { deletedBlob, mode })
  }
  const files = names.map((name) => {
    const path = file(dir, name, deleted.has(name))
    if (deleted.has(name)) {
      requireThat(!lstatSync(path, { throwIfNoEntry: false }), 'Deleted file still present')
      return { name, ...deleted.get(name) }
    }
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
  for (const entry of files) {
    const { name, original, content, deletedBlob, mode } = entry
    const path = file(dir, name, deletedBlob !== undefined)
    requireThat(!seen.has(name.toLowerCase()), 'Duplicate path')
    seen.add(name.toLowerCase())
    if (deletedBlob !== undefined) {
      const stat = lstatSync(path)
      requireThat(stat.isFile() && stat.nlink === 1, 'Upstream path changed')
      const bytes = readFileSync(path)
      const blob = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
      requireThat(
        original === undefined &&
          content === undefined &&
          mode === (stat.mode & 0o100 ? '100755' : '100644') &&
          blob === deletedBlob,
        `Upstream deletion conflict: ${name}`
      )
      unlinkSync(path)
      continue
    }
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
export function verify(app, target) {
  requireThat(realpathSync(app) === app && basename(app) === appName, 'Unsafe custom package')
  // Use the running updater's verifier, never execute a staged installer.
  const digest = run(app, '/usr/bin/python3', [
    '-IB',
    join(import.meta.dirname, 'install.py'),
    'verify',
    app,
    version(target)
  ]).trim()
  requireThat(/^[a-f0-9]{64}$/.test(digest), 'Invalid verified package digest')
  return digest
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
export async function withBuildLock(root, task, waitMs = 0) {
  const path = file(root, 'build-lock.sqlite')
  const stat = lstatSync(path, { throwIfNoEntry: false })
  requireThat(!stat || (stat.isFile() && stat.nlink === 1), 'Unsafe build lock')
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  const db = new DatabaseSync(path)
  try {
    const owner = lstatSync(path)
    const deadline = performance.now() + waitMs
    for (;;) {
      try {
        db.exec('PRAGMA journal_mode=MEMORY; BEGIN EXCLUSIVE')
        break
      } catch (error) {
        // Startup cleanup and a manual check can race. Retry only SQLITE_BUSY on acquisition.
        if (
          error.code !== 'ERR_SQLITE_ERROR' ||
          error.errcode !== 5 ||
          performance.now() >= deadline
        ) {
          throw error
        }
        await delay(100)
      }
    }
    const held = lstatSync(path)
    requireThat(
      held.isFile() && held.nlink === 1 && held.dev === owner.dev && held.ino === owner.ino,
      'Build lock replaced'
    )
    return await task()
  } finally {
    db.close()
  }
}

const releasePath = join(import.meta.dirname, 'release.json')
const hex = /^[a-f0-9]{64}$/
const assetName = 'Orca-Custom-arm64.zip'
export function releaseId(r) {
  requireThat(
    r.protocol === 1 &&
      Number.isSafeInteger(r.serial) &&
      r.serial > 0 &&
      typeof r.private === 'boolean' &&
      typeof r.repository === 'string' &&
      /^[a-zA-Z0-9-]+\/[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(r.repository) &&
      r.repository.toLowerCase() !== 'stablyai/orca' &&
      [r.base, r.commit].every((x) => typeof x === 'string' && /^[a-f0-9]{40}$/.test(x)) &&
      typeof r.snapshot === 'string' &&
      hex.test(r.snapshot) &&
      typeof r.key === 'string' &&
      publicKey(r.key).asymmetricKeyType === 'ed25519',
    'Invalid Custom release identity'
  )
  return `${version(r.version)}-r${r.serial}`
}
function publicKey(key) {
  return createPublicKey({ key: Buffer.from(key, 'base64'), type: 'spki', format: 'der' })
}
export function authenticate(envelope, current) {
  releaseId(current)
  const { payload, signature } = envelope
  requireThat(
    Object.keys(envelope).length === 2 &&
      typeof payload === 'string' &&
      payload.length < 8192 &&
      typeof signature === 'string' &&
      signature.length === 88 &&
      verifySignature(
        null,
        Buffer.from(payload),
        publicKey(current.key),
        Buffer.from(signature, 'base64')
      ),
    'Invalid Custom manifest signature'
  )
  const m = JSON.parse(payload)
  const r = m.release
  releaseId(r)
  requireThat(
    ['key', 'repository', 'private', 'protocol'].every((k) => r[k] === current[k]) &&
      typeof m.digest === 'string' &&
      hex.test(m.digest) &&
      typeof m.sha256 === 'string' &&
      hex.test(m.sha256) &&
      Number.isSafeInteger(m.size) &&
      m.size > 0 &&
      m.size <= 2 ** 31 &&
      !newer(current.version, r.version) &&
      (r.version !== current.version || r.base === current.base) &&
      (r.serial > current.serial || JSON.stringify(r) === JSON.stringify(current)),
    'Release downgrade or channel mismatch'
  )
  return m
}

export async function github(repository, path, token, request = fetch) {
  const headers = {
    'user-agent': 'Orca-Custom',
    accept: path.includes('/assets/') ? 'application/octet-stream' : 'application/vnd.github+json'
  }
  if (token) {
    headers.authorization = `Bearer ${token}`
  }
  const signal = AbortSignal.timeout(600000)
  try {
    let response = await request(`https://api.github.com/repos/${repository}${path}`, {
      headers,
      signal,
      redirect: 'manual'
    })
    if (response.status === 302 && path.includes('/assets/')) {
      const url = new URL(response.headers.get('location'))
      requireThat(
        url.origin === 'https://release-assets.githubusercontent.com' &&
          !url.username &&
          !url.password,
        'Invalid redirect'
      )
      response = await request(url, { signal, redirect: 'error' })
    }
    requireThat(response.status === 200, 'Download refused')
    return response
  } catch {
    throw new Error('GitHub release unavailable. Check access and retry.')
  }
}
async function small(response) {
  let text = ''
  for await (const chunk of response.body) {
    text += Buffer.from(chunk).toString('latin1')
    requireThat(text.length <= 1024 * 1024, 'Oversized release response')
  }
  try {
    return JSON.parse(Buffer.from(text, 'latin1').toString())
  } catch {
    throw new Error('Invalid release response')
  }
}
export async function latest(current, request) {
  releaseId(current)
  const info = await small(await request('/releases/latest'))
  requireThat(info.draft === false && info.prerelease === false, 'Not a stable Custom release')
  const asset = (name) => {
    const list = info.assets.filter((a) => a.name === name && a.state === 'uploaded')
    requireThat(
      list.length === 1 && Number.isSafeInteger(list[0].id) && list[0].id > 0,
      'Missing Custom release asset'
    )
    return `/releases/assets/${list[0].id}`
  }
  const envelope = await small(await request(asset('manifest.json')))
  const m = authenticate(envelope, current)
  requireThat(info.tag_name === `orca-custom/v${releaseId(m.release)}`, 'Release tag mismatch')
  return { envelope, path: asset(assetName) }
}
function channel(root, current) {
  releaseId(current)
  let token
  if (current.private) {
    try {
      token = run(root, '/usr/bin/security', [
        'find-generic-password',
        '-s',
        'Orca Custom Releases',
        '-a',
        current.repository,
        '-w',
        join(userInfo().homedir, 'Library/Keychains/login.keychain-db')
      ]).trim()
      requireThat(token, 'Empty token')
    } catch {
      throw new Error('Configure read-only Custom release access in Keychain.')
    }
  }
  return (path) => github(current.repository, path, token)
}
export async function download(response, path, m) {
  let size = 0
  const hash = createHash('sha256')
  await pipeline(
    response.body,
    async function* (source) {
      for await (const chunk of source) {
        size += chunk.length
        requireThat(size <= m.size, 'Oversized Custom ZIP')
        hash.update(chunk)
        yield chunk
      }
    },
    createWriteStream(path, { flags: 'wx', mode: 0o600 })
  )
  requireThat(size === m.size && hash.digest('hex') === m.sha256, 'Custom ZIP checksum mismatch')
}
function checkPackage(app, m) {
  const dir = join(app, 'Contents/Resources/orca-custom')
  requireThat(
    verify(app, m.release.version) === m.digest &&
      JSON.stringify(json(join(dir, 'release.json'))) === JSON.stringify(m.release),
    'Candidate signature changed'
  )
  const snapshot = json(join(dir, 'snapshot.json'))
  const bytes = gunzipSync(Buffer.from(snapshot.data, 'base64'), {
    maxOutputLength: 100 * 1024 * 1024
  })
  requireThat(
    sha(bytes) === m.release.snapshot &&
      snapshot.digest === m.release.snapshot &&
      JSON.parse(bytes).base === m.release.base,
    'Snapshot mismatch'
  )
}
function pin(root, envelope, m, create = false) {
  const path = file(root, `release-${m.release.serial}.sha`)
  const value = sha(envelope.payload)
  if (create && !existsSync(path)) {
    writeFileSync(path, value, { flag: 'wx', mode: 0o600 })
  }
  requireThat(read(path) === value, 'Custom release number reused')
}
function ready(root, current) {
  const path = file(root, 'ready.json')
  if (!existsSync(path)) {
    return { phase: 'current' }
  }
  const saved = json(path)
  if (!saved.envelope) {
    return { phase: 'current' }
  }
  const m = authenticate(saved.envelope, current)
  if (m.release.serial === current.serial) {
    return { phase: 'current' }
  }
  const id = releaseId(m.release)
  requireThat(saved.version === id && saved.digest === m.digest, 'Candidate changed')
  pin(root, saved.envelope, m)
  const app = join(file(root, id), appName)
  if (!lstatSync(app, { throwIfNoEntry: false })) {
    return { phase: 'current' }
  }
  checkPackage(app, m)
  return { phase: 'ready', version: id, digest: m.digest }
}
export function requireSpace(root, space = statfsSync(root)) {
  requireThat(
    space.bavail * space.bsize >= 12 * 1024 ** 3,
    'Insufficient space for Orca Custom (12 GiB minimum)'
  )
}
export async function update(action, root, current, expected, request) {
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
  const runUpdate = async () => {
    requireThat(
      !existsSync(file(root, 'active.json')),
      'Finish the pending update before preparing another'
    )
    if (action === 'clean') {
      cleanScratch(root)
      return { phase: 'current' }
    }
    if (!current) {
      if (action === 'ready') {
        return { phase: 'current' }
      }
      throw new Error('Orca Custom release channel is not configured.')
    }
    releaseId(current)
    if (action === 'ready') {
      return ready(root, current)
    }
    // Local damage must not prevent discovering a newer signed release.
    let previous
    try {
      previous = ready(root, current)
    } catch {
      previous = { phase: 'current' }
    }
    request ??= channel(root, current)
    const { envelope, path } = await latest(current, request)
    const m = authenticate(envelope, current)
    const id = releaseId(m.release)
    if (m.release.serial === current.serial) {
      return previous
    }
    pin(root, envelope, m, true)
    if (previous.version && Number(previous.version.split('-r')[1]) >= m.release.serial) {
      return previous
    }
    const failure = file(root, `${id}.failed.json`)
    if (
      ['background', 'automatic'].includes(action) &&
      existsSync(failure) &&
      json(failure).digest === m.digest
    ) {
      return {
        phase: 'error',
        quiet: true,
        message: 'Preparation failed. Retry manually.',
        version: previous.version,
        digest: previous.digest
      }
    }
    if (['check', 'background'].includes(action)) {
      return { phase: 'available', version: id }
    }
    requireThat(expected === id, 'New release detected. Check again.')
    cleanScratch(root)
    const scratch = mkdtempSync(join(root, '.build-'))
    writeFileSync(join(scratch, '.owner'), `orca-custom-build-v1:${process.pid}`, { flag: 'wx' })
    try {
      const dest = file(root, id)
      mkdirSync(dest, { recursive: true, mode: 0o700 })
      const app = join(dest, appName)
      const receipt = file(dest, '.orca-candidate.json')
      const record = JSON.stringify({ version: id, digest: m.digest, envelope })
      const existing = lstatSync(app, { throwIfNoEntry: false })
      let reusable = false
      if (existing) {
        requireThat(
          existing.isDirectory() && existing.uid === process.getuid() && realpathSync(app) === app,
          'Unsafe candidate'
        )
        try {
          checkPackage(app, m)
          reusable = true
        } catch {
          requireThat(existsSync(receipt) && read(receipt) === record, 'Unknown damaged candidate')
        }
      }
      if (!reusable) {
        requireSpace(root)
        process.stderr.write('stage:fetch\n')
        const zip = join(scratch, 'release.zip')
        await download(await request(path), zip, m)
        process.stderr.write('stage:verify\n')
        const out = join(scratch, 'unpacked')
        run(scratch, '/usr/bin/python3', [
          '-IB',
          join(import.meta.dirname, 'install.py'),
          'check-zip',
          zip
        ])
        run(scratch, '/usr/bin/ditto', ['-x', '-k', zip, out])
        requireThat(readdirSync(out).join() === appName, 'Unexpected ZIP contents')
        const staged = join(out, appName)
        checkPackage(staged, m)
        if (existing) {
          // Preserve the old directory, including any user files, outside scratch cleanup.
          const rejected = mkdtempSync(join(root, '.rejected-'))
          renameSync(app, join(rejected, appName))
        }
        renameSync(staged, app)
      }
      const stagedReceipt = join(scratch, 'receipt.json')
      writeFileSync(stagedReceipt, record, { flag: 'wx', mode: 0o600 })
      renameSync(stagedReceipt, receipt)
      const pointer = join(scratch, 'ready.json')
      writeFileSync(pointer, record, { flag: 'wx', mode: 0o600 })
      renameSync(pointer, file(root, 'ready.json'))
      if (existsSync(failure)) {
        unlinkSync(failure)
      }
      return { phase: 'ready', version: id, digest: m.digest }
    } catch (error) {
      const pending = join(scratch, 'failure.json')
      writeFileSync(
        pending,
        JSON.stringify({ format: 'orca-custom-build-v1', version: id, digest: m.digest })
      )
      renameSync(pending, failure)
      throw error
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  }
  return withBuildLock(root, runUpdate, 15000)
}

if (import.meta.main) {
  try {
    if (process.argv[2] === 'snapshot') {
      freeze(process.cwd())
    } else {
      const [action, root, current, expected] = process.argv.slice(2)
      const identity = existsSync(releasePath) ? json(releasePath) : null
      requireThat(!identity || identity.version === version(current), 'Installed version mismatch')
      console.log(
        JSON.stringify(
          action === 'handoff'
            ? ready(root, identity)
            : await update(action, root, identity, expected)
        )
      )
    }
  } catch (error) {
    console.error(
      error instanceof SyntaxError ? 'Invalid update metadata' : error.message.split('\n')[0]
    )
    process.exitCode = 1
  }
}
