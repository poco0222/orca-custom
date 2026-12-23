import { expect, it } from 'vitest'
import { observeAcpOutput } from './acp-session-output'

it('only pauses root output for the root’s own approval or tool on a shared ACP thread', () => {
  const output: string[] = []
  const deps: Parameters<typeof observeAcpOutput>[0] = {
    agent: 'antigravity',
    providerSessionId: 'root',
    sink: {
      tryAppendTransition: () => ({ accepted: true }),
      observeOutput: (_, text) => output.push(text)
    }
  }
  const join = { thread: 'root' }
  const producer = { agentId: 'child' }
  const tool = {
    type: 'item.open',
    item: 'id',
    join,
    body: { kind: 'tool-call', name: 'read', input: {}, state: 'running' }
  } as const
  const approval = {
    type: 'request.open' as const,
    request: 'id',
    join,
    body: {
      kind: 'approval' as const,
      title: 'read',
      detail: null,
      options: [],
      resolution: {
        state: 'pending' as const,
        selectedOptionId: null,
        resolvedBy: null,
        resolvedAt: null
      }
    }
  }
  observeAcpOutput(deps, 'turn', { ...tool, producer })
  observeAcpOutput(deps, 'turn', { ...approval, producer })
  expect(output).toEqual([])
  observeAcpOutput(deps, 'turn', tool)
  observeAcpOutput(deps, 'turn', approval)
  expect(output).toEqual(['', ''])
})
