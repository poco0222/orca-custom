import { describeNativeChatActiveTurnLabel } from '../../../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import type { NativeChatLiveLine } from '../../../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import type {
  NativeChatMessage,
  NativeChatToolCallBlock
} from '../../../../../../../../shared/native-chat/native-chat-types'
import { isRootAgentJournalItem } from '../../../../../../../../shared/agent-session/journal/agent-session-journal-producer'
import { nativeChatFullCommand } from '../../../../../../../../shared/native-chat/tools/native-chat-tool-input-text'
import { nativeChatToolCategory } from '../../../../../../../../shared/native-chat/tools/native-chat-tool-icon'
import type { ThinkingOrbState } from './thinking-orbs'

/** An orb, or one held back: `limited` waits out a limit, `ending` draws together after Stop. */
export type NativeChatActivityLook = ThinkingOrbState | 'limited' | 'ending'

/** What the live turn's rows show it doing: a running tool, or a reply being written. */
export type NativeChatLiveStep = 'listening' | 'searching' | 'shaping' | 'working' | 'composing'

// Orca's own command for waiting on its workers' mail.
const WAITS_FOR_WORKERS = /\borca orchestration (?:check|ask)\b.*--wait/s

function toolStep(call: NativeChatToolCallBlock): NativeChatLiveStep {
  const category = nativeChatToolCategory(call.name, call.mcpIdentity, call.input)
  switch (category) {
    case 'read':
    case 'search':
    case 'listFiles':
    case 'webSearch':
    case 'browser':
      return 'searching'
    case 'fileChange':
      return 'shaping'
    case 'unknown':
      return WAITS_FOR_WORKERS.test(nativeChatFullCommand(call.input) ?? '')
        ? 'listening'
        : 'working'
    case 'mcpToolCall':
    case 'subAgentActivity':
    case 'todoList':
    case 'other':
    case null:
      return 'working'
  }
}

/** The live turn's step, by its newest running tool, else its newest row. */
export function nativeChatLiveStep(
  messages: readonly NativeChatMessage[],
  inLiveTurn: (index: number) => boolean,
  /** A subagent's own view lists only its rows; in the chat's they belong to their own section. */
  inSubagent = false
): NativeChatLiveStep | null {
  let newest: NativeChatMessage | undefined
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!
    if (
      !inLiveTurn(index) ||
      message.role === 'system' ||
      message.role === 'user' ||
      (!inSubagent && !isRootAgentJournalItem(message))
    ) {
      continue
    }
    newest ??= message
    const running = message.blocks.findLast(
      (block) => block.type === 'tool-call' && block.state === 'running'
    )
    if (running?.type === 'tool-call') {
      return toolStep(running)
    }
  }
  // The journal marks only reasoning as running; a reply says at most that it ended.
  const writing = newest?.role === 'assistant' && newest.completedAt === undefined
  return writing && newest?.state !== 'completed' ? 'composing' : null
}

/** The orb the live line asks for; null while the turn has none (it ended, or waits on the person). */
export function nativeChatActivityLook(
  line: NativeChatLiveLine | null,
  step: NativeChatLiveStep | null
): NativeChatActivityLook | null {
  if (!line) {
    return null
  }
  const label = describeNativeChatActiveTurnLabel(line)
  if (label.source === 'compacting') {
    // Its row draws its own.
    return null
  }
  if (label.source === 'retry') {
    return label.retry.kind === 'connection_error' || label.retry.retryAt === undefined
      ? 'connecting'
      : 'limited'
  }
  if (line.stopping) {
    return 'ending'
  }
  if (line.delivering) {
    return 'connecting'
  }
  // Thinking again after a reply, before its own row arrives.
  if (line.thinking && (step === null || step === 'composing')) {
    return 'solving'
  }
  return step ?? 'breathing'
}
