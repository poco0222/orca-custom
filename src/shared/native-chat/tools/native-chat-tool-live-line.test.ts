import { describe, expect, it } from 'vitest'
import { projectStructuredItemToNativeChat } from '../../agent-session/view/structured-agent-session-projection'
import type { AgentJournalRenderItem } from '../../agent-session/journal/agent-session-journal-types'
import { isToolCallBlock, type NativeChatBlock } from '../native-chat-types'
import { lastNonEmptyToolOutputLine, nativeChatToolLiveLine } from './native-chat-tool-live-line'

describe('lastNonEmptyToolOutputLine', () => {
  it.each([
    ['one\ntwo\n\n  \n', 'two'],
    ['one\r\ntwo\r\n', 'two'],
    ['10%\r55%\r', '55%'],
    ['ok\n\u001b[32mPASS\u001b[0m a.test.ts\u001b[K\n\u001b[0m\n', 'PASS a.test.ts'],
    ['\u001b]0;window title\u0007building\n', 'building'],
    ['first', 'first'],
    ['\n\n\u001b[2K\r', null],
    ['', null]
  ])('reads %j', (output, expected) => {
    expect(lastNonEmptyToolOutputLine(output)).toBe(expected)
  })

  it('never splits a surrogate pair', () => {
    expect(lastNonEmptyToolOutputLine(`${'a'.repeat(239)}😀`)).toBe('a'.repeat(239))
  })
})

type Output = { head: string; truncated: boolean; byteLength: number }

function projectedBlocks(state: 'running' | 'completed', output?: Output): NativeChatBlock[] {
  const item: AgentJournalRenderItem = {
    itemId: 'item-1',
    revision: 1,
    sequence: 1,
    observedAt: 1,
    body: {
      kind: 'tool-call',
      name: 'Bash',
      input: { command: 'npm test' },
      state,
      ...(output ? { output: { ...output, digest: 'sha256-of-output' } } : {})
    }
  }
  return projectStructuredItemToNativeChat(item)?.blocks ?? []
}

function liveLine(blocks: readonly NativeChatBlock[]): string | null {
  return nativeChatToolLiveLine(blocks.find(isToolCallBlock) ?? null, blocks)
}

describe('nativeChatToolLiveLine', () => {
  const whole: Output = { head: 'a\nb\n', truncated: false, byteLength: 4 }

  it('reads whole output of a running call', () => {
    expect(liveLine(projectedBlocks('running', whole))).toBe('b')
  })

  it('stays silent once output was cut, the call settled, or nothing arrived', () => {
    const cut: Output = { head: 'a\nb\n', truncated: true, byteLength: 9_000 }
    expect(liveLine(projectedBlocks('running', cut))).toBeNull()
    expect(liveLine(projectedBlocks('completed', whole))).toBeNull()
    expect(liveLine(projectedBlocks('running'))).toBeNull()
  })

  it('keeps what it knows about the output off the block the journal can store', () => {
    const blocks = projectedBlocks('running', whole)
    expect(blocks[1]).toStrictEqual({
      type: 'tool-result',
      output: 'a\nb\n',
      callId: 'item-1',
      isError: false
    })
    expect(liveLine(structuredClone(blocks))).toBeNull()
  })
})
