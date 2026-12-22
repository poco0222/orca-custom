import { expect, it } from 'vitest'
import { OrchestrationDb } from '../../db/orchestration-db'
import { sameAccountRetries } from './worker-quota-accounts'

it('stops a quota chain at a late, unknown or different launch and forgets it on reopen', () => {
  const db = new OrchestrationDb(':memory:')
  const reopened = new OrchestrationDb(':memory:')
  try {
    const home = { variable: 'CODEX_HOME', path: '/fixture' }
    const a = { accountHome: home, fence: 1, accountId: 'A' }
    const b = { ...a, fence: 2, accountId: 'B' }
    const stop = { epoch: 'e', fence: 1, retries: [] }
    sameAccountRetries(db, 's', 'one', a, stop)
    sameAccountRetries(db, 's', 'late', b, stop)
    const next = { ...stop, fence: 2, retries: ['late', 'one'] }
    expect(sameAccountRetries(db, 's', 'two', b, next)).toEqual([])
    const retry = { ...next, retries: ['two', 'late', 'one'] }
    expect(sameAccountRetries(db, 's', 'three', b, retry)).toEqual(['two'])
    expect(sameAccountRetries(reopened, 's', 'three', b, retry)).toEqual([])
    expect(sameAccountRetries(db, 'other', 'three', b, retry)).toEqual([])
    expect(
      sameAccountRetries(db, 's', 'four', { ...a, fence: 2 }, { ...next, retries: ['two', 'one'] })
    ).toEqual([])
  } finally {
    reopened.close()
    db.close()
  }
})

it('requires a known payer across launches and never reassigns a replayed turn', () => {
  const db = new OrchestrationDb(':memory:')
  try {
    const accountHome = { variable: 'CODEX_HOME', path: '/fixture' }
    const retry = (id: string, fence: number, accountId?: string) =>
      sameAccountRetries(
        db,
        's',
        id,
        { accountHome, fence, accountId },
        {
          epoch: 'e',
          fence,
          retries: id === 'first' ? [] : ['first']
        }
      )
    retry('first', 1)
    expect(retry('same', 1)).toEqual(['first'])
    expect(retry('unknown', 2)).toEqual([])
    expect(retry('first', 2, 'B')).toEqual([])
    expect(retry('next', 2, 'B')).toEqual([])
  } finally {
    db.close()
  }
})

it.each(['resetAll', 'resetTasks', 'close'] as const)(
  'releases quota attribution on %s',
  (release) => {
    const db = new OrchestrationDb(':memory:')
    try {
      const accountHome = { variable: 'CODEX_HOME', path: '/fixture' }
      const retry = (id: string, fence: number, retries: string[]) =>
        sameAccountRetries(
          db,
          's',
          id,
          { accountHome, fence, accountId: 'A' },
          {
            epoch: 'e',
            fence,
            retries
          }
        )
      retry('first', 1, [])
      expect(retry('second', 2, ['first'])).toEqual(['first'])
      db[release]()
      expect(retry('third', 3, ['second'])).toEqual([])
    } finally {
      if (!db.isClosed) {
        db.close()
      }
    }
  }
)
