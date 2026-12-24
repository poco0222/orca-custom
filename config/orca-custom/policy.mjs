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
// Exact exceptions for deletions from v1.4.311. The installed updater has no Git tree.
const deletionPaths = new Set([
  'config/patches/serve-sim@0.1.47.patch',
  'mobile/app/+native-intent.tsx',
  'mobile/app/h/[hostId]/[...page].tsx',
  'mobile/app/h/[hostId]/accounts.tsx',
  'mobile/app/h/[hostId]/accounts.web.tsx',
  'mobile/app/h/[hostId]/agent-history/[worktreeId].tsx',
  'mobile/app/h/[hostId]/agent-history/[worktreeId].web.tsx',
  'mobile/app/h/[hostId]/automations.tsx',
  'mobile/app/h/[hostId]/automations.web.tsx',
  'mobile/app/h/[hostId]/edit.tsx',
  'mobile/app/h/[hostId]/edit.web.tsx',
  'mobile/app/h/[hostId]/files/[worktreeId].tsx',
  'mobile/app/h/[hostId]/files/[worktreeId].web.tsx',
  'mobile/app/h/[hostId]/files/preview/[worktreeId].tsx',
  'mobile/app/h/[hostId]/files/preview/[worktreeId].web.tsx',
  'mobile/app/h/[hostId]/group/[groupId].tsx',
  'mobile/app/h/[hostId]/group/[groupId].web.tsx',
  'mobile/app/h/[hostId]/history/[worktreeId].tsx',
  'mobile/app/h/[hostId]/index.tsx',
  'mobile/app/h/[hostId]/index.web.tsx',
  'mobile/app/h/[hostId]/items/[worktreeId].tsx',
  'mobile/app/h/[hostId]/items/[worktreeId].web.tsx',
  'mobile/app/h/[hostId]/mcp.tsx',
  'mobile/app/h/[hostId]/mcp.web.tsx',
  'mobile/app/h/[hostId]/new-workspace.tsx',
  'mobile/app/h/[hostId]/new-workspace.web.tsx',
  'mobile/app/h/[hostId]/pr/[worktreeId].tsx',
  'mobile/app/h/[hostId]/review/[worktreeId].tsx',
  'mobile/app/h/[hostId]/review/[worktreeId].web.tsx',
  'mobile/app/h/[hostId]/session/[worktreeId].tsx',
  'mobile/app/h/[hostId]/session/[worktreeId].web.tsx',
  'mobile/app/h/[hostId]/shared/[environmentId]/[sessionId].tsx',
  'mobile/app/h/[hostId]/shared/[environmentId]/[sessionId].web.tsx',
  'mobile/app/h/[hostId]/shared/[environmentId]/index.tsx',
  'mobile/app/h/[hostId]/shared/[environmentId]/index.web.tsx',
  'mobile/app/h/[hostId]/source-control/[worktreeId].tsx',
  'mobile/app/h/[hostId]/source-control/[worktreeId].web.tsx',
  'mobile/app/h/[hostId]/tasks.tsx',
  'mobile/app/h/[hostId]/tasks.web.tsx',
  'mobile/patches/@xterm__addon-webgl@0.20.0-beta.333.patch',
  'mobile/patches/braces@3.0.3.patch',
  'mobile/patches/deepmerge@4.3.1.patch',
  'mobile/patches/picomatch@2.3.2.patch',
  'mobile/patches/picomatch@4.0.7.patch',
  'mobile/patches/react-native-gesture-handler@3.4.0.patch',
  'mobile/patches/react-native-libsodium@1.7.0.patch',
  'mobile/patches/react-native-webview@14.0.1.patch',
  'mobile/patches/react-native@0.88.2.patch',
  'mobile/patches/sprintf-js@1.1.3.patch'
])
function file(root, name, deleting = false) {
  requireThat(
    (/^[a-zA-Z0-9_./-]+$/.test(name) || (deleting && deletionPaths.has(name))) &&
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
  for (const name of [
    '.npmrc',
    '.pnpmfile.cjs',
    'pnpmfile.cjs',
    '.cargo/config.toml',
    '.cargo/config'
  ]) {
    requireThat(!existsSync(file(dir, name)), 'Unexpected build configuration')
  }
  const { scripts, engines, packageManager } = json(file(dir, 'package.json'))
  const selected = {}
  const queue = new Set([
    'install',
    'prepare',
    'pnpm:devPreinstall',
    'build',
    'check:changed',
    'ensure:electron-runtime'
  ])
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
  const workspace = read(file(dir, 'pnpm-workspace.yaml'))
  // Keep executable hooks and allowed dependency builds pinned, independently of lockfile churn.
  const allowedHook = 'pnpmfile: config/pnpmfile.cjs'
  const controls = workspace.match(
    /^(?:packages|allowBuilds|permissions|pnpmfile|minimumReleaseAge|dangerouslyAllowAllBuilds|ignoreScripts|shellEmulator|scriptShell|globalPnpmfile|globalDir|storeDir):[^\n]*(?:\n[ \t]+[^\n]*)*/gm
  )
  result[''] = {
    engines,
    packageManager,
    selected,
    controls: controls?.filter((line) => line !== allowedHook)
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
