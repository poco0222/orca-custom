import { readCodexTurnId } from '../../app-server/codex-structured-thread-facts'
import { readRecord } from '../../app-server/codex-item-field-readers'
import { CODEX_TOKEN_USAGE_METHOD } from '../background-work/codex-subagent-activity'
import type {
  CodexJournalItemNotification,
  CodexJournalTranslatorDeps
} from './codex-structured-journal-contracts'

const tools = new Set([
  'commandExecution',
  'fileChange',
  'mcpToolCall',
  'dynamicToolCall',
  'webSearch',
  'imageView',
  'imageGeneration',
  'collabAgentToolCall'
])
const deltas = new Set([
  'item/agentMessage/delta',
  'item/plan/delta',
  'item/reasoning/summaryTextDelta',
  'item/reasoning/textDelta'
])

export class CodexSessionOutput {
  private turn?: string
  private thread?: string
  private watermark?: number
  private readonly running = new Set<string>()
  private readonly seen = new Set<string>()
  private sealed = false
  private receivedUsage = false
  private ambiguous = false
  private compacting = false

  constructor(private readonly write: CodexJournalTranslatorDeps['sink']['observeOutput']) {}

  approval(turn: string | null): void {
    if (this.turn === turn && !this.sealed) {
      this.sealed = true
      this.write?.(turn, '')
    }
  }

  observe(
    turn: string,
    { method, params, threadId }: CodexJournalItemNotification,
    live: boolean
  ): void {
    if (live && method === 'turn/started' && readCodexTurnId(params)) {
      if (this.thread === threadId && this.turn === turn) {
        return
      }
      if (this.thread !== threadId) {
        this.watermark = undefined
      }
      this.thread = threadId
      this.turn = turn
      this.running.clear()
      this.seen.clear()
      this.sealed = this.receivedUsage = this.ambiguous = this.compacting = false
      this.write?.(turn, '', 'start')
      return
    }
    this.thread ??= threadId
    if (threadId !== this.thread) {
      return
    }
    const record = readRecord(params)
    if (method === CODEX_TOKEN_USAGE_METHOD) {
      const usage = readRecord(record.tokenUsage)
      const output = readRecord(usage.last).outputTokens
      const total = readRecord(usage.total).outputTokens
      if (
        !readCodexTurnId(params) ||
        typeof total !== 'number' ||
        !Number.isSafeInteger(total) ||
        total <= (this.watermark ?? 0)
      ) {
        return
      }
      // Commands and late receipts advance the thread total without owning the live response.
      const previous = this.watermark
      this.watermark = total
      if (
        !live ||
        turn !== this.turn ||
        this.compacting ||
        this.ambiguous ||
        this.receivedUsage ||
        typeof output !== 'number' ||
        !Number.isSafeInteger(output) ||
        output <= 0 ||
        output > total ||
        (previous !== undefined && total - previous !== output)
      ) {
        return
      }
      this.receivedUsage = true
      this.write?.(turn, '', output)
      return
    }
    if (!live || turn !== this.turn) {
      return
    }
    const item = readRecord(record.item)
    if (
      method === 'thread/compacted' ||
      (item.type === 'contextCompaction' &&
        (method === 'item/started' || method === 'item/completed'))
    ) {
      this.approval(turn)
      this.compacting = method === 'item/started'
      this.ambiguous = true
      return
    }
    if (this.compacting) {
      if (method === 'item/completed' && typeof item.id === 'string') {
        this.running.delete(item.id)
      }
      return
    }
    if (deltas.has(method) && record.itemId && typeof record.delta === 'string' && record.delta) {
      if (this.sealed || this.receivedUsage) {
        // Text can resume while a background command is still running.
        this.running.clear()
        this.ambiguous ||= !this.receivedUsage
        this.sealed = this.receivedUsage = false
      }
      this.write?.(turn, record.delta)
      return
    }
    if (typeof item.id !== 'string' || typeof item.type !== 'string' || !tools.has(item.type)) {
      return
    }
    if (method === 'item/started' && !this.seen.has(item.id)) {
      this.seen.add(item.id)
      this.running.add(item.id)
      this.approval(turn)
    } else if (method === 'item/completed' && this.running.delete(item.id) && !this.running.size) {
      // There is no response ID to disambiguate a missing receipt after the next request starts.
      this.ambiguous ||= !this.receivedUsage
      this.receivedUsage = this.sealed = false
      this.write?.(turn, '', 'resume')
    }
  }
}
