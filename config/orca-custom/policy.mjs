import { createHash } from 'node:crypto'
import { readFileSync, existsSync, lstatSync } from 'node:fs'
import { join } from 'node:path'
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const read = (file) => readFileSync(file, 'utf8')
const json = (file) => JSON.parse(read(file))
function requireThat(ok, message) {
  if (!ok) {
    throw new Error(message)
  }
}
function file(root, name, deleting = false) {
  requireThat(
    (/^[a-zA-Z0-9_./-]+$/.test(name) ||
      (deleting && name === 'config/patches/serve-sim@0.1.47.patch')) &&
      !name
        .split('/')
        .some((part) => ['', '.', '..', '.git', 'node_modules'].includes(part.toLowerCase())),
    'Unsafe snapshot path'
  )
  let path = root
  for (const part of name.split('/')) {
    path = join(path, part)
    try {
      requireThat(!lstatSync(path).isSymbolicLink(), `Refusing symlink in ${name}`)
    } catch (e) {
      if (e.code !== 'ENOENT') {
        throw e
      }
    }
  }
  return path
}

// Compare only executed package scripts and the controls around installation, identity and signing.
export function buildPolicy(dir) {
  const result = {}
  for (const prefix of ['', 'mobile/']) {
    for (const name of [
      '.npmrc',
      '.pnpmfile.cjs',
      'pnpmfile.cjs',
      '.cargo/config.toml',
      '.cargo/config'
    ]) {
      requireThat(!existsSync(file(dir, prefix + name)), 'Unexpected build configuration')
    }
    const { scripts, engines, packageManager } = json(file(dir, `${prefix}package.json`))
    const selected = {}
    const queue = new Set(['install', 'prepare', 'pnpm:devPreinstall'])
    if (!prefix) {
      for (const entry of ['build', 'check:changed', 'ensure:electron-runtime']) {
        queue.add(entry)
      }
    }
    for (const task of queue) {
      for (const key of [task, `pre${task}`, `post${task}`]) {
        const script = scripts?.[key]
        if (script) {
          selected[key] = script
          for (const match of script.matchAll(/\bpnpm (?:run )?([\w:-]+)/g)) {
            queue.add(match[1])
          }
        }
      }
    }
    const workspace = read(file(dir, `${prefix}pnpm-workspace.yaml`))
    // Keep executable hooks and allowed dependency builds pinned, independently of lockfile churn.
    const allowedHook = prefix
      ? 'pnpmfile: ../config/pnpmfile.cjs'
      : 'pnpmfile: config/pnpmfile.cjs'
    const controls = workspace.match(
      /^(?:packages|allowBuilds|permissions|pnpmfile|minimumReleaseAge|dangerouslyAllowAllBuilds|ignoreScripts|shellEmulator|scriptShell|globalPnpmfile|globalDir|storeDir):[^\n]*(?:\n[ \t]+[^\n]*)*/gm
    )
    result[prefix] = {
      engines,
      packageManager,
      selected,
      controls: controls?.filter((line) => line !== allowedHook)
    }
  }
  for (const name of [
    'config/.bun-version',
    'config/pnpmfile.cjs',
    'config/scripts/development/setup/install-dev-cli.mjs',
    'config/orca-custom/update.mjs',
    'config/orca-custom/install.py',
    'config/orca-custom/package.cjs',
    'config/orca-custom/policy.mjs',
    'config/orca-custom/custom-boot.cjs'
  ]) {
    result[name] = sha(readFileSync(file(dir, name)))
  }
  for (const name of [
    'config/electron-builder.config.cjs',
    'electron.vite.config.ts',
    'config/scripts/native-build/macos/build-computer-macos.mjs',
    'config/scripts/native-build/macos/build-menu-bar-macos.mjs',
    'config/scripts/native-build/macos/build-notification-status-macos.mjs',
    'config/scripts/native-build/macos/swift-cli-helper-macos.mjs',
    'config/scripts/native-build/node-addons/rebuild-native-deps.mjs',
    'config/scripts/generate-node-compile-cache.cjs'
  ]) {
    const source = read(file(dir, name))
    if (name === 'config/electron-builder.config.cjs') {
      requireThat(
        /publish:\s*custom\s*\?\s*null/.test(source) &&
          (source.match(/const identity\s*=\s*custom\s*\?\s*'-'/g) ?? []).length === 2,
        'Custom signing or publishing guard missing'
      )
    }
    result[name] = source
      .split('\n')
      .map((line) => line.trim())
      .filter(
        (line) =>
          !line.startsWith('//') &&
          /ORCA_CUSTOM_BUILD|ORCA_MAC_RELEASE|afterSign|afterAllArtifactBuild|disableAsarIntegrity|\bcustom\b|appId\b|productName:|protocols:|\bidentity\b|codesign|notari[sz]|CSC_|publish\b|\.app\/Contents|\/usr\/local\/|\/Applications\/|install-dev-cli|(?:--global|(?:npm|pnpm) (?:i|install|link) -g)|security find-identity/i.test(
            line
          )
      )
  }
  return sha(JSON.stringify(result))
}

export { file, sha, read, json, requireThat }
