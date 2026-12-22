import { expect, it, vi } from 'vitest'
import { OrchestrationDb } from '../../db/orchestration-db'
import { StructuredMailBurstWait } from './structured-mail-coalesce'
import { StructuredMailOverdue } from './structured-mail-overdue'
import { StructuredMailStartRetry } from './structured-mail-start-retry'

it('discards pending mail checks on close and lets the same mailbox start fresh after reopening', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  let db = new OrchestrationDb(':memory:')
  const getDb = () => db
  const checks: string[] = []
  const burst = new StructuredMailBurstWait({
    idle: async () => true,
    redrive: () => checks.push('burst'),
    getDb
  })
  const overdue = new StructuredMailOverdue(() => checks.push('overdue'), getDb)
  const retry = new StructuredMailStartRetry(() => checks.push('retry'), [100], undefined, getDb)
  const row = {
    mailbox_handle: 'm',
    message_id: 'x',
    session_id: 's',
    operation_id: 'op',
    minted_at_ms: 0
  }
  const arm = async () => {
    expect(await burst.waits(db, 'm', 's', [])).toBe(true)
    expect(overdue.overdue(row, 'epoch', true)).toBe(false)
    expect(retry.scheduleRefused('m', 's')).toBe(true)
  }
  try {
    await arm()
    db.close()
    db = new OrchestrationDb(':memory:')
    vi.runOnlyPendingTimers()
    expect(checks).toEqual([])
    await arm()
    vi.runOnlyPendingTimers()
    expect(checks.sort()).toEqual(['burst', 'overdue', 'retry'])
  } finally {
    db.close()
    vi.useRealTimers()
  }
})
