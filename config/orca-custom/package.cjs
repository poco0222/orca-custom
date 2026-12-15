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

module.exports = config
