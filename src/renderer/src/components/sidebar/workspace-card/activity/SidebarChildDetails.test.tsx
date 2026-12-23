// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DashboardAgentRow from '@/components/dashboard/DashboardAgentRow'
import type { DashboardAgentRow as AgentRow } from '@/components/dashboard/rows/dashboard-agent-row'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { StructuredChatNaming } from '@/runtime/native-chat/naming/structured-conversation-name'
import { useAppStore } from '@/store'
import { chatPaneKey } from '../../../../../../shared/agent-session/view/structured-agent-session-projection'
import type { Tab } from '../../../../../../shared/workspace-layout/tab-groups/tab-types'
import { CompactAgentRow } from './worktree-card-compact-agent-row'

const mocks = vi.hoisted(() => {
  const state: { naming: StructuredChatNaming; items: unknown[] | undefined } = {
    naming: { name: null, forkSourceId: null, userNamed: false },
    items: undefined
  }
  return state
})
vi.mock('@/runtime/native-chat/naming/structured-conversation-name', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useStructuredChatTabNaming: () => mocks.naming
}))
vi.mock(
  '@/components/native-chat/session/structured/read/structured-agent-session-read-owner-registry',
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    findStructuredAgentSessionReadOwner: () =>
      mocks.items && { getSnapshot: () => ({ state: { items: mocks.items } }) }
  })
)

const SESSION = '22222222-2222-4222-8222-222222222222'
const PARENT = chatPaneKey('11111111-1111-4111-8111-111111111111')
const brief = (spec: string, id = 'task_two') =>
  `You are working inside Orca, a multi-agent IDE. Your task ID is: ${id} === TASK === ${spec}`

function chatTab(patch: Partial<Tab> = {}): Tab {
  return {
    id: 'worker-tab',
    entityId: SESSION,
    contentType: 'agent-session',
    agentSessionAgent: 'claude',
    worktreeId: 'workspace',
    groupId: 'group',
    executionHostId: 'local',
    label: 'Claude Chat',
    customLabel: null,
    color: null,
    sortOrder: 0,
    createdAt: 1,
    ...patch
  }
}

function worker(title: string, spec: string): AgentRow {
  const paneKey = chatPaneKey(SESSION)
  return {
    paneKey,
    agentType: 'claude',
    state: 'working',
    startedAt: 1,
    tab: {
      id: 'worker-tab',
      ptyId: null,
      worktreeId: 'workspace',
      title: 'Terminal title',
      customTitle: null,
      color: null,
      sortOrder: 0,
      createdAt: 1
    },
    lineage: { depth: 1, isFirstSibling: true, isLastSibling: true, childCount: 0 },
    entry: {
      paneKey,
      agentType: 'claude',
      model: 'claude-opus-5-6',
      state: 'working',
      prompt: brief(spec),
      updatedAt: 1,
      stateStartedAt: 1,
      stateHistory: [],
      orchestration: {
        taskId: 'task_two',
        dispatchId: 'ctx_two',
        parentPaneKey: PARENT,
        taskTitle: title,
        displayName: title
      }
    }
  }
}

function show(kind: 'tree' | 'dashboard', agent: AgentRow, tab?: Tab): string {
  useAppStore.setState({ unifiedTabsByWorktree: tab ? { workspace: [tab] } : {} })
  const { container } = render(
    <TooltipProvider>
      {kind === 'tree' ? (
        <CompactAgentRow agent={agent} now={2} onActivate={() => {}} />
      ) : (
        <DashboardAgentRow
          agent={agent}
          now={2}
          sidebarInline
          onActivate={() => {}}
          onDismiss={() => {}}
        />
      )}
    </TooltipProvider>
  )
  return container.textContent ?? ''
}

beforeEach(() => {
  mocks.naming = { name: null, forkSourceId: null, userNamed: false }
  mocks.items = undefined
})
afterEach(cleanup)

describe.each(['tree', 'dashboard'] as const)('%s worker name', (kind) => {
  const agent = worker('Second dispatch', 'Check the second change')

  it('shows the saved chat name beside the model, not the dispatch title', () => {
    mocks.naming = { ...mocks.naming, name: 'Saved chat name' }
    const text = show(kind, agent, chatTab())
    expect(text).toContain('Opus · Saved chat name')
    expect(text).not.toContain('Second dispatch')
  })

  it('keeps a saved name exactly as the tab shows it, salutation included', () => {
    mocks.naming = { ...mocks.naming, name: 'Opus, review the change' }
    expect(show(kind, agent, chatTab())).toContain('Opus · Opus, review the change')
  })

  it('prefers the custom label over the host name, and a user rename over both', () => {
    mocks.naming = { ...mocks.naming, name: 'Host name' }
    expect(show(kind, agent, chatTab({ customLabel: 'My label' }))).toContain('Opus · My label')
    cleanup()
    mocks.naming = { name: 'Renamed by hand', forkSourceId: null, userNamed: true }
    expect(show(kind, agent, chatTab({ customLabel: 'My label' }))).toContain(
      'Opus · Renamed by hand'
    )
  })

  it('falls back to the dispatch title only while the chat has no name', () => {
    expect(show(kind, agent, chatTab())).toContain('Opus · Second dispatch')
  })

  it('keeps the dispatch title for remote chats and terminal workers', () => {
    mocks.naming = { ...mocks.naming, name: 'Remote chat name' }
    expect(show(kind, agent, chatTab({ executionHostId: 'runtime:remote' }))).toContain(
      'Opus · Second dispatch'
    )
    cleanup()
    expect(show(kind, agent)).toContain('Opus · Second dispatch')
  })
})

describe('dispatch details', () => {
  function details(agent: AgentRow, task?: string): string {
    if (task) {
      const text = `You are working inside Orca, a multi-agent IDE.\nYour task ID is: task_two\n\n=== TASK ===\n${task}`
      mocks.items = [
        {
          body: {
            kind: 'message',
            role: 'user',
            blocks: [{ type: 'text', text }],
            from: {
              senders: [],
              orchestration: { message: 'task', taskId: 'task_two', dispatchId: 'ctx_two' }
            }
          }
        }
      ]
    }
    show('tree', agent, chatTab())
    fireEvent.pointerEnter(document.querySelector('[data-workspace-agent-row]')!)
    act(() => vi.advanceTimersByTime(400))
    return screen.getByRole('tooltip').textContent ?? ''
  }
  const count = (text: string, part: string) => text.split(part).length - 1

  beforeEach(() => {
    vi.useFakeTimers()
    mocks.naming = { ...mocks.naming, name: 'Saved chat name' }
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('names the current dispatch beside its full task', () => {
    const text = details(worker('Second dispatch', 'Check it'), 'Check it\nand report back')
    expect(count(text, 'Second dispatch')).toBe(1)
    expect(text).toContain('Check it\nand report back')
  })

  it('does not repeat a dispatch name already shown', () => {
    expect(count(details(worker('Second dispatch', 'Check it')), 'Second dispatch')).toBe(1)
    cleanup()
    expect(
      count(details(worker('Saved chat name', 'Check it'), 'Check it'), 'Saved chat name')
    ).toBe(1)
    cleanup()
    expect(
      count(details(worker(`${'long '.repeat(15)}lo...`, 'x'), `# ${'long '.repeat(30)}`), 'lo...')
    ).toBe(0)
  })
})
