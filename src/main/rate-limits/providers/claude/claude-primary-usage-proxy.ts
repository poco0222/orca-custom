import { runProcess } from '@orca/process-host'
import { lstat, realpath } from 'node:fs/promises'
import { userInfo } from 'node:os'
import { dirname, join, sep } from 'node:path'
import { CUSTOM_BUILD } from '../../../../shared/custom-build'
import type { NetworkProxySettings } from '../../../../shared/network/network-proxy'
import {
  workSlot,
  WORK_ID,
  checkedClaudeSlot,
  primaryClaudeDir,
  primaryClaudeLauncher
} from '../../../claude-accounts/runtime-auth/primary-claude'
import type { ClaudeRuntimeAuthPreparation } from '../../../claude-accounts/runtime-auth/runtime-auth-types'

export type ClaudeUsageAccount = {
  configDir: string
  networkProxySettings?: NetworkProxySettings
  primaryDir?: string
}

export function claudeUsageAccount(
  auth: ClaudeRuntimeAuthPreparation | undefined,
  networkProxySettings?: NetworkProxySettings
): ClaudeUsageAccount | undefined {
  if (!auth || auth.runtime === 'wsl') {
    return undefined
  }
  const account: ClaudeUsageAccount = { configDir: auth.configDir, networkProxySettings }
  if (CUSTOM_BUILD && process.platform === 'darwin') {
    const dir = workSlot() ? Reflect.get(process, 'orcaCustomClaudeDir') : primaryClaudeDir()
    const work = workSlot()
    if (work && (auth.configDir === work.dir || auth.provenance === `profile:${WORK_ID}`)) {
      if (
        auth.provenance !== `profile:${WORK_ID}` ||
        auth.configDir !== work.dir ||
        auth.envPatch.CLAUDE_CONFIG_DIR !== work.dir ||
        auth.readingAccount?.accountId !== WORK_ID
      ) {
        return undefined
      }
      return { ...account, primaryDir: work.dir }
    }
    if (work && auth.provenance !== 'system') {
      return undefined
    }
    const system = auth.provenance === 'system' && auth.configDir === dir
    const profile = auth.provenance.startsWith('profile:') && auth.configDir !== dir
    if (
      !dir ||
      !auth.configDir ||
      auth.envPatch.CLAUDE_CONFIG_DIR !== auth.configDir ||
      !(system || profile)
    ) {
      return undefined
    }
    // Managed profiles keep their own credentials but always use the primary network.
    account.primaryDir = dir
  }
  return account
}

type PrimaryProxy = { httpProxyUrl: string; httpProxyBypassRules: '' }
const unavailable = 'Claude usage proxy unavailable.'

async function checkUsageProxy(configDir: string, signal?: AbortSignal): Promise<PrimaryProxy> {
  const isWork = workSlot()?.dir === configDir
  const launcher = workSlot() ? checkedClaudeSlot(configDir).launcher : primaryClaudeLauncher()
  const { homedir, uid } = userInfo()
  if (!launcher || !launcher.startsWith(homedir + sep) || !configDir.startsWith(homedir + sep)) {
    throw new Error(unavailable)
  }
  const bin = dirname(launcher)
  const tool = join(bin, isWork ? 'claude-env' : 'claude-env-ny')
  for (const path of [bin, launcher, tool, configDir]) {
    const info = await lstat(path)
    const valid =
      path === bin || path === configDir
        ? info.isDirectory()
        : info.isFile() && info.nlink === 1 && (info.mode & 0o100) !== 0
    if (
      (isWork && path === configDir && info.mode & 0o077) ||
      !valid ||
      info.uid !== uid ||
      info.mode & 0o022 ||
      (await realpath(path)) !== path
    ) {
      throw new Error(unavailable)
    }
  }
  const result = await runProcess({
    program: tool,
    args: ['usage-proxy'],
    cwd: bin,
    env: { HOME: homedir, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LC_ALL: 'en_US.UTF-8' },
    signal,
    timeoutMs: isWork ? 30_000 : 10_000,
    terminationBarrier: true,
    maxOutputBytes: 4096,
    killOnOutputLimit: true
  })
  if (
    result.code !== 0 ||
    result.signal ||
    result.stderr ||
    result.timedOut ||
    result.outputTruncated ||
    signal?.aborted
  ) {
    throw new Error(unavailable)
  }
  const value = JSON.parse(result.stdout)
  if (
    value?.configDir !== configDir ||
    Object.keys(value).length !== 2 ||
    !Number.isInteger(value.port) ||
    value.port < 1 ||
    value.port > 65535
  ) {
    throw new Error(unavailable)
  }
  return { httpProxyUrl: `http://127.0.0.1:${value.port}`, httpProxyBypassRules: '' }
}

// The account object belongs to one read. Only its optional second GET may reuse the check.
const grantChecks = new WeakMap<ClaudeUsageAccount, { proxy: PrimaryProxy; until: number }>()

export async function primaryUsageProxy(
  account: ClaudeUsageAccount | undefined,
  request: 'usage' | 'grants' | 'claim',
  signal?: AbortSignal
): Promise<PrimaryProxy | null> {
  if (!CUSTOM_BUILD || process.platform !== 'darwin') {
    return null
  }
  if (
    !account?.primaryDir ||
    (account.primaryDir !== account.configDir &&
      workSlot() &&
      [account.primaryDir, account.configDir].includes(workSlot()!.dir)) ||
    (account.primaryDir !== Reflect.get(process, 'orcaCustomClaudeDir') &&
      account.primaryDir !== workSlot()?.dir)
  ) {
    throw new Error(unavailable)
  }
  const previous = grantChecks.get(account)
  grantChecks.delete(account)
  if (request === 'grants' && previous && previous.until > performance.now()) {
    return previous.proxy
  }
  const proxy = await checkUsageProxy(account.primaryDir, signal).catch(() => {
    if (signal?.aborted) {
      throw new DOMException('Request aborted before send', 'AbortError')
    }
    throw new Error(unavailable)
  })
  if (request === 'usage') {
    grantChecks.set(account, { proxy, until: performance.now() + 10_000 })
  }
  return proxy
}
