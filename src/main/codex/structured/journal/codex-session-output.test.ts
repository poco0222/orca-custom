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
