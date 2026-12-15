// Build-only wrapper: neither executable probe is allowed to run from the production identity.
const fs = require('node:fs')
const { join, dirname } = require('node:path')
const { execFileSync: run } = require('node:child_process')
const assert = require('node:assert/strict')
const u = process.cwd()
assert.equal(join(u, 'config/orca-custom'), __dirname)
assert.equal(process.env.ORCA_CUSTOM_BUILD, '1')
assert.equal(process.env.ORCA_BACKGROUND_LAUNCH, '1')
assert(process.env.HOME && process.env.HOME !== require('node:os').userInfo().homedir)
assert(process.env.TMPDIR && fs.realpathSync(process.env.TMPDIR) === process.env.TMPDIR)
const scripts = join(u, 'config/scripts')
const cache = require(join(scripts, 'generate-node-compile-cache.cjs'))
const boot = require(
  join(scripts, 'desktop-distribution/runtime-verification/verify-packaged-daemon-entry.cjs')
)
const { macTerminalHostPaths } = require(
  join(scripts, 'macos/terminal-host-bundle/macos-terminal-host-bundle.cjs')
)
const generated = cache.generateNodeCompileCache
const checked = boot.verifyPackagedMacTerminalHostBoots
const staging = process.env.TMPDIR
const clone = (src, dst, kind) => {
  fs.mkdirSync(dirname(dst), { recursive: true })
  run('/bin/cp', ['-cR', src, dst])
  const file = join(dst, 'Contents/Info.plist')
  const read = () => JSON.parse(run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', file]))
  const original = read()
  assert.equal(original.CFBundleIdentifier, 'com.orca-custom.app')
  const identity = `local.fixture.orca310.${kind}`
  run('/usr/bin/plutil', ['-replace', 'CFBundleIdentifier', '-string', identity, file])
  for (const key of ['CFBundleURLTypes', 'CFBundleDocumentTypes']) {
    if (key in original) {
      run('/usr/bin/plutil', ['-remove', key, file])
    }
  }
  if (kind === 'pty') {
    run('/usr/bin/codesign', [
      '-f',
      '-s',
      '-',
      '--identifier',
      identity,
      '--options',
      'runtime',
      '--entitlements',
      join(u, 'resources/build/entitlements.mac.plist'),
      dst
    ])
    run('/usr/bin/codesign', ['--verify', '--strict', dst])
  }
  const result = read()
  assert.equal(result.CFBundleIdentifier, identity)
  assert(!result.CFBundleURLTypes && !result.CFBundleDocumentTypes)
  console.log('[isolated]', kind, dst, identity, 'no protocol or file associations')
}
boot.verifyPackagedMacTerminalHostBoots = async (app, options) => {
  const tmp = fs.mkdtempSync(join(staging, 'terminal-'))
  try {
    const path = join(tmp, 'Probe')
    clone(macTerminalHostPaths(app).bundle, macTerminalHostPaths(path).bundle, 'pty')
    await checked(path, options)
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
cache.generateNodeCompileCache = async (options) => {
  const tmp = fs.mkdtempSync(join(staging, 'compile-'))
  try {
    assert.equal(options.productFilename, 'Orca Custom')
    const app = join(tmp, 'Orca Custom.app')
    clone(join(options.appOutDir, 'Orca Custom.app'), app, 'cache')
    const resourcesDir = join(app, 'Contents/Resources')
    const result = await generated({ ...options, resourcesDir, appOutDir: tmp })
    assert.equal(result.skipped, false)
    const out = join(options.resourcesDir, 'node-compile-cache')
    assert(!fs.existsSync(out))
    fs.renameSync(join(resourcesDir, 'node-compile-cache'), out)
    console.log('[isolated] only node-compile-cache returned before final signing')
    return result
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
const config = require(join(u, 'config/electron-builder.config.cjs'))
assert.equal(config.appId, 'com.orca-custom.app')
assert.equal(config.publish, null)

assert.equal(config.mac.identity, '-')
assert.equal(config.afterSign, undefined)
assert.equal(config.afterAllArtifactBuild, undefined)
config.forceCodeSigning = true
let verified = false
config.afterSign = async ({ appOutDir, electronPlatformName, arch }) => {
  assert.equal(electronPlatformName, 'darwin')
  assert.equal(arch, 3)
  assert.equal(appOutDir, join(u, 'dist/mac-arm64'))
  const app = join(appOutDir, 'Orca Custom.app')
  const leaf = '1A64886FC7E5E1F662DC5067290692D01303F009'
  const keychain = join(
    require('node:os').userInfo().homedir,
    'Library/Keychains/login.keychain-db'
  )
  const entitlements = (path) => run('/usr/bin/codesign', ['-d', '--entitlements', '-', path])
  const targets = [
    ['Contents/Helpers/Orca Agents.app', '', 'Orca Agents'],
    ['Contents/Resources/Orca Computer Use.app', '.computer-use', 'orca-computer-use-macos'],
    ['Contents/Resources/Orca Menu Bar.app', '.menu-bar', 'orca-menu-bar'],
    ['', '', 'Orca Custom']
  ]
  run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
  for (const [relative, suffix, name] of targets) {
    const path = join(app, relative)
    const file = join(path, 'Contents/Info.plist')
    const id = config.appId + suffix
    for (const item of [file, join(path, 'Contents/MacOS', name)]) {
      assert.equal(fs.realpathSync(item), item)
      assert.equal(fs.lstatSync(item).nlink, 1)
    }
    const info = JSON.parse(run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', file]))
    assert.equal(info.CFBundleIdentifier, id)
    assert.equal(info.CFBundleExecutable, name)
    const grants = entitlements(path)
    const plist = fs.readFileSync(file)
    run('/usr/bin/codesign', [
      '--force',
      '--sign',
      leaf,
      '--keychain',
      keychain,
      '--timestamp=none',
      '--identifier',
      id,
      '--preserve-metadata=entitlements',
      '--requirements',
      `=designated => identifier "${id}" and certificate leaf = H"${leaf}"`,
      path
    ])
    assert.deepEqual(entitlements(path), grants)
    assert.deepEqual(fs.readFileSync(file), plist)
  }
  const { verify } = await import('./update.mjs')
  verify(app, require(join(u, 'package.json')).version)
  verified = true
}
config.afterAllArtifactBuild = () => {
  assert(verified, 'Missing final Orca Custom signature')
  return []
}

module.exports = config
