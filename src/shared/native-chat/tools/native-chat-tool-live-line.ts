import {
  stripAnsiEscapeSequences,
  TERMINAL_CONTROL_CHARACTER_PATTERN
} from '../../terminal/protocol/escape/ansi-escape-sequences'
import { sliceAtCodeUnitLimit } from '../../text/surrogate-safe-text-slice'
import { holdsWholeToolOutput } from './native-chat-tool-output-extent'
import type {
  NativeChatBlock,
  NativeChatToolCallBlock,
  NativeChatToolResultBlock
} from '../native-chat-types'

const MAX_LIVE_LINE_LENGTH = 240
/** Raw characters read from one line; enough for the drawn length plus its escapes. */
const MAX_RAW_LINE_LENGTH = 4_000

/** The newest line a terminal would show: a carriage return starts a line over, as progress bars do. */
export function lastNonEmptyToolOutputLine(output: string): string | null {
  let end = output.length
  while (end > 0) {
    const start = Math.max(output.lastIndexOf('\n', end - 1), output.lastIndexOf('\r', end - 1)) + 1
    const raw = output.slice(start, Math.min(end, start + MAX_RAW_LINE_LENGTH))
    const line = stripAnsiEscapeSequences(raw)
      .replace(TERMINAL_CONTROL_CHARACTER_PATTERN, '')
      .replaceAll('\t', ' ')
      .trim()
    if (line) {
      return sliceAtCodeUnitLimit(line, MAX_LIVE_LINE_LENGTH)
    }
    end = start - 1
  }
  return null
}

/** Only a call its provider reports as running has a newest line, and only output held whole ends in it. */
export function nativeChatToolLiveLine(
  call: NativeChatToolCallBlock | null,
  blocks: readonly NativeChatBlock[]
): string | null {
  if (call?.state !== 'running' || call.callId === undefined) {
    return null
  }
  const result = blocks.findLast(
    (block): block is NativeChatToolResultBlock =>
      block.type === 'tool-result' && block.callId === call.callId
  )
  return result && holdsWholeToolOutput(result) ? lastNonEmptyToolOutputLine(result.output) : null
}
