import { expect, it } from 'vitest'
import { parseJournalRow } from './journal-row-schema'
import { mailRejectionRetry } from '../../../../shared/agent-session/requests/structured-agent-session-dispatch-rejection'

it('reads legacy start failures and preserves an explicit final verdict across storage', () => {
  const row = {
    v: 4,
    epoch: 'chat',
    seq: 1,
    fence: 1,
    ts: 1,
    kind: 'dispatch',
    clientMessageId: 'send',
    state: 'rejected',
    providerItemId: null,
    reason: null
  }
  for (const rejection of [
    { kind: 'providerStartFailed' },
    { kind: 'providerStartFailed', startFinal: true }
  ]) {
    const parsed = parseJournalRow(JSON.stringify({ ...row, rejection }))
    expect(parsed).toEqual({ ok: true, row: { ...row, rejection } })
    if (parsed.ok && parsed.row.kind === 'dispatch') {
      expect(
        mailRejectionRetry({
          dispatchState: 'rejected',
          reason: null,
          rejection: parsed.row.rejection
        })
      ).toEqual({ retryable: !rejection.startFinal })
    }
  }
})
