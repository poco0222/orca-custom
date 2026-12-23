import { expect, it } from 'vitest'
import { createCodexJournalTranslator } from './codex-structured-journal-translation'

it('counts only accepted Codex root deltas from the live turn', () => {
  const output: string[] = []
  const translator = createCodexJournalTranslator({
    primaryThreadId: () => 't',
    sink: {
      appendItem: () => {},
      appendTombstone: () => {},
      publish: () => {},
      observeOutput: (_, text) => output.push(text)
    }
  })
  function send(method: string, delta: string, threadId = 't', dispatchSequenceAtReceipt = 0) {
    translator.handle({
      type: 'notification',
      sessionId: 's',
      threadId,
      method,
      dispatchSequenceAtReceipt,
      params: { threadId, turn: { id: 'turn' }, turnId: 'turn', itemId: delta, delta }
    })
  }
  send('turn/started', 'open')
  send('item/agentMessage/delta', 'reply')
  send('item/agentMessage/delta', 'old', 't', -1)
  send('item/commandExecution/outputDelta', 'tool')
  send('item/reasoning/summaryTextDelta', 'thought')
  send('item/agentMessage/delta', 'child', 'other')
  send('turn/completed', 'close')
  send('item/agentMessage/delta', 'late')
  translator.dispose()
  expect(output).toEqual(['reply', 'thought'])
})
