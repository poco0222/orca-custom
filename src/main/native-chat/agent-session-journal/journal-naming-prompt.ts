import { firstStructuredChatNamingPrompt } from '../../../shared/native-chat/transcript/structured-chat-naming-eligibility'
import { firstStructuredAgentSessionPrompt } from '../../../shared/agent-session/requests/structured-agent-session-first-prompt'
import { agentJournalSubmissionKey } from '../../../shared/agent-session/journal/agent-session-journal-item-key'
import { journalDomainInputForItem } from './journal-domain-status-inputs'
import { journalDomainContextHead } from './journal-sql-continuation-context'
import type { JournalSqlScope } from './journal-sql-scope'
import type { AgentJournalRenderItem } from '../../../shared/agent-session/journal/agent-session-journal-types'
export type NamingInputProof = { key: string; dispatchId?: string }
export function namingPrompt(
  scope: JournalSqlScope,
  floor: number,
  hostStartedAt?: number,
  proof?: NamingInputProof
): string {
  let after = [floor, -1, -1]
  for (;;) {
    const rows = scope.db
      .prepare(`SELECT payload_json,sequence,sequence_index,ordinal FROM journal_items
      INDEXED BY journal_items_root_position WHERE session_id=? AND epoch=? AND hidden=0 AND root=1
      AND kind='message' AND message_role='user' AND command_entry=0 AND sequence>?
      AND (sequence,sequence_index,ordinal)>(?,?,?) ORDER BY sequence,sequence_index,ordinal LIMIT ?`)
      .all(...scope.prefix, floor, ...after, hostStartedAt === undefined ? 128 : 2)
    const items = rows.map((row) =>
      scope.decode<AgentJournalRenderItem>(scope.examined(row).payload_json)
    )
    if (hostStartedAt !== undefined) {
      if (items.length !== 1) {
        return ''
      }
      const first = items[0]
      const alias = scope.db
        .prepare(`SELECT item_id FROM journal_item_aliases
        WHERE session_id=? AND epoch=? AND provider_item_id=?`)
        .get(...scope.prefix, first.itemId)
      const input = journalDomainInputForItem(
        scope,
        alias ? String(scope.examined(alias).item_id) : first.itemId
      )
      const send =
        input &&
        (input.providerItemId === first.itemId ||
          agentJournalSubmissionKey(input.clientMessageId) === first.itemId)
          ? input
          : undefined
      const cursor = journalDomainContextHead(scope.db, scope)
      if (proof) {
        if (
          floor !== 0 ||
          !send ||
          send.dispatchState !== 'accepted' ||
          send.recovered ||
          send.submittedAt < hostStartedAt ||
          JSON.stringify([cursor.epoch, send.clientMessageId]) !== proof.key ||
          first.body.kind !== 'message' ||
          first.body.origin !== undefined
        ) {
          return ''
        }
        if (proof.dispatchId) {
          const task = first.body.from?.orchestration
          // Return only a verified identifier, never the worker preamble.
          return task?.message === 'task' && task.dispatchId === proof.dispatchId ? task.taskId : ''
        }
        if (first.body.from) {
          return ''
        }
      }
      return firstStructuredChatNamingPrompt(
        {
          sessionId: scope.sessionId,
          cursor,
          items,
          submissions: send && (floor === 0 || (send.acceptedSequence ?? 0) > floor) ? [send] : []
        },
        hostStartedAt
      )
    }
    const prompt = firstStructuredAgentSessionPrompt(items)
    if (prompt || rows.length < 128) {
      return prompt
    }
    const last = rows.at(-1)!
    after = [Number(last.sequence), Number(last.sequence_index), Number(last.ordinal)]
  }
}
