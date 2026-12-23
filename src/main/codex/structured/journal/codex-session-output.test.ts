import { SessionOutputRates } from '../../../native-chat/agent-session-wire/observations/session-output-rates'
import { expect, it } from 'vitest'
import { createCodexJournalTranslator } from './codex-structured-journal-translation'

it('counts only accepted Codex root deltas from the live turn', () => {
  const output: (string | number)[] = []
  const translator = createCodexJournalTranslator({
    primaryThreadId: () => 't',
    sink: {
      appendItem: () => {},
      appendTombstone: () => {},
      publish: () => {},
      observeOutput: (_, text, response) => output.push(response ?? text)
    }
  })
  function send(method: string, delta: string, threadId = 't', dispatchSequenceAtReceipt = 0) {
    translator.handle({
      type: 'notification',
      sessionId: 's',
      threadId,
      method,
      dispatchSequenceAtReceipt,
      params: {
        threadId,
        turn: { id: 'turn' },
        turnId: 'turn',
        ...(method === 'item/started'
          ? { item: { type: 'userMessage', id: 'u', content: [{ type: 'text', text: delta }] } }
          : {}),
        itemId: delta,
        delta,
        tokenUsage: { last: { outputTokens: 7 }, total: { outputTokens: 500 } }
      }
    })
  }
  send('turn/started', 'open')
  send('item/started', 'prompt')
  send('item/agentMessage/delta', 'reply')
  send('item/agentMessage/delta', 'old', 't', -1)
  send('item/commandExecution/outputDelta', 'tool')
  send('item/reasoning/summaryTextDelta', 'thought')
  send('item/agentMessage/delta', 'child', 'other')
  send('thread/tokenUsage/updated', 'old', 't', -1)
  send('thread/tokenUsage/updated', 'child', 'other')
  send('thread/tokenUsage/updated', 'current')
  send('turn/completed', 'close')
  send('item/agentMessage/delta', 'late')
  translator.dispose()
  expect(output).toEqual(['start', 'reply', 'thought', 7])
})

function outputHarness() {
  let at = 0
  const rates = new SessionOutputRates(
    () => {},
    () => at
  )
  const translator = createCodexJournalTranslator({
    primaryThreadId: () => 't',
    sink: {
      appendItem: () => {},
      appendTombstone: () => {},
      publish: () => {},
      observeOutput: (...args) => rates.observe('s', 'codex', undefined, ...args)
    }
  })
  const send = (method: string, id = '', total = 0, sequence = 0, turnId = 'turn') =>
    translator.handle({
      type: 'notification',
      sessionId: 's',
      threadId: 't',
      method,
      dispatchSequenceAtReceipt: sequence,
      params: {
        threadId: 't',
        turnId,
        turn: { id: turnId },
        item: {
          type: id === 'compact' ? 'contextCompaction' : 'commandExecution',
          id,
          command: 'echo'
        },
        itemId: id,
        delta: '数据',
        tokenUsage: { last: { outputTokens: 40 }, total: { outputTokens: total } }
      }
    })
  const usage = (total: number, sequence = 0) =>
    send('thread/tokenUsage/updated', '', total, sequence)
  const snapshot = () => {
    const events: unknown[] = []
    rates.replay((e) => events.push(e.rate))
    return events
  }
  return {
    send,
    usage,
    snapshot,
    translator,
    time: (ms: number) => {
      at = ms
    }
  }
}

it('seals the first parallel tool and resumes after the last, ignoring duplicate usage, replay and compaction', () => {
  const { send, usage, snapshot, translator, time } = outputHarness()
  send('turn/started')
  time(500)
  send('item/agentMessage/delta', 'a')
  time(1000)
  send('item/started', 'tool1')
  time(2000)
  send('item/started', 'tool2')
  usage(500, -1)
  usage(100)
  expect(snapshot()).toEqual([{ phase: 'average', tokensPerSecond: 40, approximate: false }])
  send('item/completed', 'tool1')
  time(8000)
  send('item/completed', 'tool2')
  usage(100)
  time(8500)
  send('item/agentMessage/delta', 'b')
  time(9000)
  usage(140)
  expect(snapshot()).toEqual([{ phase: 'average', tokensPerSecond: 40, approximate: true }])
  send('item/started', 'compact')
  time(12000)
  usage(180)
  send('item/completed', 'compact')
  expect(snapshot()).toEqual([{ phase: 'average', tokensPerSecond: 40, approximate: true }])
  translator.dispose()
})

it('keeps estimates when a usage receipt crosses a request boundary', () => {
  const { send, usage, snapshot, translator, time } = outputHarness()
  send('turn/started')
  time(1000)
  send('item/agentMessage/delta', 'a')
  send('item/started', 'tool')
  time(8000)
  send('item/completed', 'tool')
  time(9000)
  send('item/agentMessage/delta', 'b')
  time(9500)
  usage(100)
  usage(100)
  time(10000)
  send('item/started', 'second')
  expect(snapshot()).toEqual([
    { phase: 'average', tokensPerSecond: 4000 / 3000, approximate: true }
  ])
  translator.dispose()
})

it('uses fresh root text when a command continues in the background and ignores its later close', () => {
  const { send, usage, snapshot, translator, time } = outputHarness()
  send('turn/started')
  time(1000)
  send('item/started', 'tool')
  usage(100)
  time(8000)
  send('item/agentMessage/delta', 'b')
  time(8500)
  send('item/completed', 'tool')
  time(9000)
  send('item/agentMessage/delta', 'b')
  time(10000)
  send('item/started', 'second')
  expect(snapshot()).toEqual([{ phase: 'average', tokensPerSecond: 14, approximate: true }])
  translator.dispose()
})

it.each(['command', 'late'])('tracks %s usage only as a thread watermark across turns', (kind) => {
  const { send, usage, time, snapshot, translator } = outputHarness()
  send('turn/started')
  time(1000)
  usage(100)
  send('turn/completed')
  if (kind === 'command') {
    translator.beginCommand({
      clientMessageId: 'c',
      turnId: 'c',
      identity: { provider: 'orca', clientMessageId: 'c' },
      resultIdentity: { provider: 'orca', clientMessageId: 'r' },
      running: { kind: 'turn', turnId: 'c', state: 'running' }
    })
    send('turn/started', '', 0, 0, 'compact')
  }
  time(2000)
  send('thread/tokenUsage/updated', '', 600, 0, kind === 'command' ? 'compact' : 'turn')
  expect(snapshot()).toEqual([{ phase: 'average', tokensPerSecond: 40, approximate: false }])
  send('turn/started', '', 0, 0, 'next')
  time(2500)
  send('thread/tokenUsage/updated', '', 100, 0, 'next')
  expect(snapshot()).toEqual([])
  time(3000)
  send('thread/tokenUsage/updated', '', 640, 0, 'next')
  expect(snapshot()).toEqual([{ phase: 'average', tokensPerSecond: 40, approximate: false }])
  send('turn/started', '', 0, 0, 'third')
  time(4000)
  send('thread/tokenUsage/updated', '', 640, 0, 'third')
  expect(snapshot()).toEqual([])
  translator.dispose()
})

it('retires a tool closed during compaction before timing the next tool return', () => {
  const { send, time, snapshot, translator } = outputHarness()
  send('turn/started')
  time(1000)
  send('item/started', 'old')
  send('item/started', 'compact')
  send('item/completed', 'old')
  send('item/completed', 'compact')
  send('item/started', 'new')
  time(5000)
  send('item/completed', 'new')
  time(6000)
  send('item/agentMessage/delta', 'reply')
  send('item/started', 'next')
  expect(snapshot()).toEqual([{ phase: 'average', tokensPerSecond: 2, approximate: true }])
  translator.dispose()
})
