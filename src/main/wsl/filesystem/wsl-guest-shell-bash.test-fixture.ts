import { spawnSync } from 'node:child_process'
import { userInfo } from 'node:os'
import { isAbsolute, join } from 'node:path'

// Never silently drop Bash cases when the host shell lacks BASHPID or bracketed paste.
export function hasGuestShell(file: string): boolean {
  return (
    process.platform !== 'win32' && (file === 'bash' || spawnSync(file, ['--version']).status === 0)
  )
}

// The release check redirects HOME. Bun follows it even in userInfo(), whereas
// the Node executable supplied by run-vitest resolves the macOS account home.
function macTestBash(): string {
  const node = process.env.ORCA_TEST_NODE_EXECUTABLE
  const home =
    process.versions.bun && node
      ? spawnSync(node, ['-p', 'require("node:os").userInfo().homedir'], {
          encoding: 'utf8',
          timeout: 5000,
          env: { PATH: process.env.PATH }
        }).stdout?.trim()
      : userInfo().homedir
  if (!home || !isAbsolute(home)) {
    throw new Error('Cannot locate macOS test tools. Set ORCA_TEST_GUEST_BASH to an absolute path.')
  }
  return join(home, 'DevTools/tools/bash/5.2.37/bin/bash')
}

let verifiedBash: string | undefined

export function guestShell(file: string): string {
  if (file !== 'bash' || process.platform === 'win32') {
    return file
  }
  if (verifiedBash) {
    return verifiedBash
  }
  const override = process.env.ORCA_TEST_GUEST_BASH
  if (override && !isAbsolute(override)) {
    throw new Error('ORCA_TEST_GUEST_BASH must be an absolute path')
  }
  const candidates = override ? [override] : ['bash']
  if (!override && process.platform === 'darwin') {
    candidates.push(macTestBash())
  }
  for (const candidate of candidates) {
    const check = spawnSync(
      candidate,
      [
        '--noprofile',
        '--norc',
        '-c',
        '(( BASH_VERSINFO[0] > 5 || (BASH_VERSINFO[0] == 5 && BASH_VERSINFO[1] >= 1) )) && [[ -n "$BASHPID" ]]'
      ],
      { env: { PATH: process.env.PATH }, timeout: 5000 }
    )
    if (check.status === 0) {
      verifiedBash = candidate
      return candidate
    }
  }
  throw new Error(
    'WSL exit tests require Bash 5.1+ for BASHPID and bracketed paste. Set ORCA_TEST_GUEST_BASH to its absolute path.'
  )
}
