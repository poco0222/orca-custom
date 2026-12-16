import { app } from 'electron'
import { join, resolve } from 'node:path'
import { runProcess } from '@orca/process-host'
import type { UpdaterSetupOptions } from './lifecycle/updater-setup'
import { armInstall, updatesRoot, probeInstall } from './custom-install'
import type { UpdateStatus } from '../../shared/updater/update-status-types'
type CustomStatus = NonNullable<UpdateStatus['custom']>
const stages = ['fetch', 'verify'] as const
type Action = 'clean' | 'ready' | 'check' | 'background' | 'prepare' | 'automatic'
export const shutdown = new AbortController()
const processes = new Set<Promise<unknown>>()
export async function command(
  action: Action,
  version = '',
  signal?: AbortSignal,
  progress?: (status: CustomStatus) => void
): Promise<CustomStatus> {
  const tools = resolve(app.getPath('appData'), '..', '..', 'DevTools')
  const node = join(tools, 'runtimes/nodejs/current/bin/node')
  let pending = ''
  const child = runProcess({
    program: '/usr/bin/nice',
    args: [
      '-n',
      '10',
      node,
      join(process.resourcesPath, 'orca-custom/update.mjs'),
      action,
      updatesRoot(),
      app.getVersion(),
      version
    ],
    env: {
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
      HOME: updatesRoot(),
      LANG: 'en_US.UTF-8',
      ORCA_BACKGROUND_LAUNCH: '1'
    },
    detached: true,
    terminationBarrier: 'wait-for-posix-group',
    signal: signal ? AbortSignal.any([signal, shutdown.signal]) : shutdown.signal,
    timeoutMs: action === 'prepare' || action === 'automatic' ? null : 120000,
    onStderr: (chunk) => {
      if (!signal || signal.aborted || !version || !progress) {
        return
      }
      const lines = (pending + String(chunk)).split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines) {
        const stage = stages.find((name) => line === `stage:${name}`)
        if (stage) {
          progress({ phase: 'building', version, stage })
        }
      }
    },
    maxOutputBytes: 8192
  })
  processes.add(child)
  try {
    const result = await child
    if (result.code !== 0) {
      throw new Error(
        result.stderr
          .trim()
          .split('\n')
          .findLast((line) => !line.startsWith('stage:'))
          ?.slice(-300) || 'Local update failed'
      )
    }
    return JSON.parse(result.stdout)
  } finally {
    processes.delete(child)
  }
}

export async function stopCommands(): Promise<void> {
  shutdown.abort()
  await Promise.allSettled(processes)
}

export async function startInstall(
  options: UpdaterSetupOptions,
  version: string,
  digest: string,
  isCurrent: () => boolean
): Promise<void> {
  const ready = await command('ready')
  if (
    shutdown.signal.aborted ||
    !isCurrent() ||
    ready.phase !== 'ready' ||
    ready.version !== version ||
    ready.digest !== digest
  ) {
    throw new Error('Candidate changed')
  }
  await armInstall(options, version, digest, () => !shutdown.signal.aborted && isCurrent())
}

export async function prepareRestart(
  options: UpdaterSetupOptions,
  candidate: { version: string; digest: string },
  valid: () => boolean,
  assertTrusted: () => void,
  signal: AbortSignal
) {
  const current = () => {
    try {
      assertTrusted()
      return !signal.aborted && valid()
    } catch {
      return false
    }
  }
  const ready = await command('ready')
  if (
    !current() ||
    ready.phase !== 'ready' ||
    ready.version !== candidate.version ||
    ready.digest !== candidate.digest
  ) {
    return false
  }
  const { releaseForCustomUpdate } = await import('./custom-idle')
  return (await releaseForCustomUpdate(options, current)) && (await probeInstall()) && current()
}
