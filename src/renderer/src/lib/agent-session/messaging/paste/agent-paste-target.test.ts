// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import { pasteAgentLaunchPromptOnceReady } from '@/lib/agent-session/launch/prompt/launch-agent-tab-prompt-paste'
import { pasteDraftToAgentPtyWhenReady, pasteDraftWhenAgentReady } from './agent-paste-draft'

const mocks = vi.hoisted(() => ({
  inspect: vi.fn(),
  send: vi.fn(),
  composerSeen: vi.fn(),
  toast: vi.fn()
}))

vi.mock('sonner', () => ({ toast: { message: mocks.toast, error: vi.fn() } }))
vi.mock('@/runtime/hosted-terminals/inspection/runtime-terminal-process-inspection', () => ({
  inspectRuntimeTerminalProcess: mocks.inspect
}))
vi.mock('@/runtime/hosted-terminals/input/runtime-terminal-verified-input', () => ({
  sendRuntimePtyInputVerified: mocks.send
}))
vi.mock('./agent-draft-readiness', () => ({ waitForAgentDraftInputReady: mocks.composerSeen }))

const TAB = 'tab-1'
const TARGET = 'pty-target'
const NEIGHBOR = 'pty-neighbor'
const UNVERIFIABLE = {
  foregroundProcess: null,
  hasChildProcesses: false,
  verdict: 'unverifiable',
  reason: 'old_host'
}

type Foreground = { name: string; children?: boolean } | 'unverifiable'

/** Answers each terminal's reads the way a local host does: a named process, or a fresh group verdict. */
function foregrounds(read: (ptyId: string) => Foreground): void {
  mocks.inspect.mockImplementation(
    async (ptyId: string, options?: { foregroundOnly?: boolean }) => {
      const foreground = read(ptyId)
      if (foreground === 'unverifiable') {
        return UNVERIFIABLE
      }
      const shell = foreground.name === 'zsh'
      return {
        foregroundProcess: foreground.name,
        hasChildProcesses: foreground.children ?? !shell,
        ...(options?.foregroundOnly
          ? {
              foregroundObservation: {
                ptyId,
                ptyIncarnationId: 'inc-1',
                authorityGeneration: 'gen-1',
                observationEpoch: 1,
                capturedAgeMs: 0,
                verdict: 'observed',
                source: 'pty-master',
                foregroundKind: shell ? 'shell' : 'non-shell',
                processName: foreground.name
              }
            }
          : {})
      }
    }
  )
}

function written(ptyId = TARGET): string[] {
  return mocks.send.mock.calls.filter((call) => call[0] === ptyId).map((call) => call[1])
}

async function launch(
  args: Partial<Parameters<typeof pasteDraftWhenAgentReady>[0]> = {}
): Promise<{ delivered: boolean; notices: string[] }> {
  const notices: string[] = []
  const pending = pasteDraftWhenAgentReady({
    tabId: TAB,
    content: 'rm -rf build',
    agent: 'opencode',
    submit: true,
    forcePaste: true,
    launchPty: Promise.resolve(TARGET),
    onTimeout: () => notices.push('timeout'),
    onAgentExited: () => notices.push('exited'),
    onUnconfirmedDelivery: () => notices.push('unconfirmed'),
    ...args
  })
  await vi.runAllTimersAsync()
  return { delivered: await pending, notices }
}

const PASTE = '\x1b[200~rm -rf build\x1b[201~'

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  mocks.send.mockResolvedValue(true)
  mocks.composerSeen.mockResolvedValue(true)
  // The launch pane is second in its split tab; the first pane shows another agent idle.
  useAppStore.setState({
    ptyIdsByTabId: { [TAB]: [NEIGHBOR, TARGET] },
    runtimePaneTitlesByTabId: { [TAB]: { 1: '✳ Claude Code', 2: 'OpenCode ready' } }
  })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('launch prompt with no composer seen in its terminal', () => {
  beforeEach(() => mocks.composerSeen.mockResolvedValue(false))

  it('writes nothing when only a neighboring pane shows the agent', async () => {
    foregrounds((ptyId) => ({ name: ptyId === NEIGHBOR ? 'opencode' : 'zsh' }))

    await expect(launch()).resolves.toEqual({ delivered: false, notices: ['timeout'] })
    expect(mocks.send).not.toHaveBeenCalled()
  })

  it('does not take an idle title for a process its host cannot prove', async () => {
    foregrounds(() => 'unverifiable')

    await expect(launch({ submit: false })).resolves.toEqual({
      delivered: false,
      notices: ['timeout']
    })
    expect(mocks.send).not.toHaveBeenCalled()
  })

  it.each([
    ['the agent by name', { name: 'opencode' }],
    ['a node wrapper running it', { name: 'node', children: true }]
  ])('delivers to a slow agent once its terminal shows %s', async (_label, foreground) => {
    let reads = 0
    foregrounds((ptyId) => {
      reads += 1
      return ptyId === TARGET && reads > 2 ? foreground : { name: 'zsh' }
    })

    await expect(launch()).resolves.toEqual({ delivered: true, notices: ['unconfirmed'] })
    expect(written()).toEqual([PASTE, '\r'])
    expect(written(NEIGHBOR)).toEqual([])
  })

  it('does not trust a cached agent name over a fresh read of the shell', async () => {
    foregrounds(() => ({ name: 'zsh' }))
    const fresh = mocks.inspect.getMockImplementation()!
    mocks.inspect.mockImplementation(async (ptyId, options) =>
      options?.foregroundOnly
        ? fresh(ptyId, options)
        : { foregroundProcess: 'opencode', hasChildProcesses: true }
    )

    await expect(launch()).resolves.toEqual({ delivered: false, notices: ['exited'] })
    expect(mocks.send).not.toHaveBeenCalled()
  })
})

describe('launch prompt after its composer was seen', () => {
  it('pastes no draft into the shell the agent left behind', async () => {
    foregrounds(() => ({ name: 'zsh' }))

    await expect(launch({ submit: false })).resolves.toEqual({
      delivered: false,
      notices: ['exited']
    })
    const onAgentExited = vi.fn()
    const direct = pasteDraftToAgentPtyWhenReady({
      ptyId: TARGET,
      content: 'draft',
      agent: 'opencode',
      onAgentExited
    })
    await vi.runAllTimersAsync()
    await expect(direct).resolves.toBe(false)
    expect(onAgentExited).toHaveBeenCalledOnce()
    expect(mocks.send).not.toHaveBeenCalled()
  })

  it('withholds Enter when the agent exits after the paste', async () => {
    foregrounds(() => ({ name: mocks.send.mock.calls.length > 0 ? 'zsh' : 'opencode' }))

    await expect(launch()).resolves.toEqual({ delivered: false, notices: ['exited'] })
    expect(written()).toEqual([PASTE])
  })

  it('withholds only the retry Enter when the agent exits after the first', async () => {
    foregrounds(() => ({ name: mocks.send.mock.calls.length > 1 ? 'zsh' : 'codex' }))

    await expect(launch({ agent: 'codex' })).resolves.toEqual({ delivered: true, notices: [] })
    expect(written()).toEqual([PASTE, '\r'])
  })

  it('delivers to a paired host that proves nothing, but not to one that proves its shell idle', async () => {
    const remote = 'remote:env-1@@term-1'
    foregrounds(() => 'unverifiable')
    await expect(launch({ launchPty: Promise.resolve(remote) })).resolves.toEqual({
      delivered: true,
      notices: []
    })
    expect(written(remote)).toEqual([PASTE, '\r'])

    mocks.send.mockClear()
    mocks.inspect.mockResolvedValue({
      foregroundProcess: 'zsh',
      hasChildProcesses: false,
      idleShellProven: true
    })
    await expect(launch({ launchPty: Promise.resolve(remote) })).resolves.toEqual({
      delivered: false,
      notices: ['exited']
    })
    expect(mocks.send).not.toHaveBeenCalled()
  })
})

it('hands an unsent prompt back after the user switched workspaces', async () => {
  mocks.composerSeen.mockResolvedValue(false)
  foregrounds(() => ({ name: 'zsh' }))
  const writeClipboardText = vi.fn()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the Copy action reads only this method.
  window.api = { ui: { writeClipboardText } } as unknown as typeof window.api
  useAppStore.setState({
    activeWorktreeId: 'wt-other',
    tabsByWorktree: {
      'wt-1': [
        {
          id: TAB,
          ptyId: NEIGHBOR,
          worktreeId: 'wt-1',
          title: 'Terminal 1',
          customTitle: null,
          color: null,
          sortOrder: 0,
          createdAt: 1
        }
      ]
    }
  })

  const pending = pasteAgentLaunchPromptOnceReady({
    worktreeId: 'wt-1',
    tabId: TAB,
    agent: 'opencode',
    content: 'line one\nline two',
    prompt: 'line one\nline two',
    submit: true,
    launchPty: Promise.resolve(TARGET)
  })
  await vi.runAllTimersAsync()

  await expect(pending).resolves.toEqual({ delivered: false, failureNotified: true })
  mocks.toast.mock.calls[0]?.[1]?.action.onClick()
  expect(writeClipboardText).toHaveBeenCalledWith('line one\nline two')
})
