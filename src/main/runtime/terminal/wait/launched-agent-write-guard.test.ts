import { expect, it } from 'vitest'
import type { LaunchedAgentForeground } from './launched-agent-foreground'
import { createLaunchedAgentWriteGuard } from './launched-agent-write-guard'

function setup() {
  const terminal = { incarnationId: 1 }
  const listeners = new Set<(data: string) => void>()
  const emit = (data: string) => listeners.forEach((listener) => listener(data))
  const pane: { foreground: LaunchedAgentForeground; duringRead: () => void } = {
    foreground: 'agent',
    duringRead: () => {}
  }
  const guard = createLaunchedAgentWriteGuard(
    {
      launchedAgentTerminalIdentity: () => terminal,
      launchedAgentHostProvesAgent: () => false,
      subscribeToTerminalData: (_, listener) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      readLaunchedAgentForeground: async () => {
        const snapshot = pane.foreground
        await Promise.resolve()
        pane.duringRead()
        return snapshot
      }
    },
    'codex',
    { unprovableHost: 'write-unless-shell' }
  )
  return { guard, emit, pane, terminal, listeners }
}

it.each(['paste', 'Enter', 'legacy paste'])(
  'refuses %s when the shell returns during the foreground read',
  async (stage) => {
    const { guard, emit, pane, listeners } = setup()
    if (stage === 'legacy paste') {
      pane.foreground = 'unknown'
    }
    if (stage === 'Enter') {
      await guard.beforeWrite('pty')
      emit('\x1b[?2004l')
    }
    const write = guard.beforeWrite('pty')
    pane.foreground = 'shell'
    emit('\x1b]13')
    emit('3;D\x07')
    await expect(write).rejects.toThrow('agent_not_in_foreground')
    expect(listeners.size).toBe(0)
  }
)

it.each(['agent', 'unknown'] as const)(
  'permits a stable %s after startup enables bracketed paste',
  async (foreground) => {
    const { guard, emit, pane } = setup()
    pane.foreground = foreground
    const write = guard.beforeWrite('pty')
    emit('\x1b[?2004h')
    await expect(write).resolves.toBeUndefined()
    guard.dispose()
  }
)

it('refuses unstable foreground instead of retrying indefinitely', async () => {
  const { guard, emit, pane } = setup()
  let markers = 2
  pane.duringRead = () => {
    if (markers-- <= 0) {
      return
    }
    emit('\x1b[?2004h')
  }
  await expect(guard.beforeWrite('pty')).rejects.toThrow('agent_not_in_foreground')
})

it.each(['dispose', 'replace'])(
  'checks cancellation and identity during a retry (%s)',
  async (action) => {
    const { guard, emit, pane, terminal } = setup()
    pane.duringRead = () => {
      emit('\x1b[?2004h')
      pane.duringRead = () => {
        if (action === 'dispose') {
          guard.dispose()
        } else {
          terminal.incarnationId++
        }
      }
    }
    await expect(guard.beforeWrite('pty')).rejects.toThrow('request_aborted')
  }
)
