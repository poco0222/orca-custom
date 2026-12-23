import { agentSessionReplyBoundaryBody } from '../../native-chat/agent-session-journal/item-lifecycle/journal-payload-bounds'
import { SessionOutputRates } from '../../native-chat/agent-session-wire/observations/session-output-rates'
import { spellProviderTimelineKey } from '../../native-chat/agent-session-timeline/provider-timeline-identity'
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

it('accepts whole-turn output only with uninterrupted timing', () => {
  let at = 0
  const rates = new SessionOutputRates(
    () => {},
    () => at
  )
  const deps: Parameters<typeof observeAcpOutput>[0] = {
    agent: 'antigravity',
    providerSessionId: 'root',
    sink: {
      tryAppendTransition: () => ({ accepted: true }),
      observeOutput: (...args) => rates.observe('s', 'antigravity', undefined, ...args)
    }
  }
  for (const turn of ['clean', 'tool', 'wake', 'close']) {
    const id = spellProviderTimelineKey('root', { source: 'provider', value: turn })
    const join = { thread: 'root', turn }
    observeAcpOutput(deps, id, {
      type: 'input.accepted',
      clientMessageId: 'c',
      join,
      requestedAt: at
    })
    at += 1000
    observeAcpOutput(deps, id, {
      type: 'text.delta',
      item: { id: 'r' },
      channel: 'assistant',
      text: '数据',
      join
    })
    if (turn === 'tool') {
      observeAcpOutput(deps, id, {
        type: 'item.open',
        item: 'x',
        join,
        body: { kind: 'tool-call', name: 'read', input: {}, state: 'running' }
      })
    }
    at += 3000
    if (turn === 'close') {
      observeAcpOutput(deps, id, {
        type: 'item.close',
        item: 'x',
        join,
        body: { kind: 'tool-call', name: 'read', input: {}, state: 'completed' }
      })
    }
    if (turn === 'wake') {
      observeAcpOutput(deps, id, {
        type: 'item.update',
        item: 'boundary',
        join,
        body: { kind: 'status', ...agentSessionReplyBoundaryBody() }
      })
    }
    observeAcpOutput(deps, null, {
      type: 'turn.end',
      turn,
      at,
      state: 'completed',
      outcome: 'success',
      outputTokens: 160
    })
    const result: unknown[] = []
    rates.replay((e) => result.push(e.rate))
    expect(result).toEqual([
      {
        phase: 'average',
        approximate: turn !== 'clean',
        tokensPerSecond: turn !== 'clean' ? 2 : 40
      }
    ])
  }
})
