import type { AgentSessionLaunchedAccount } from '../../../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import type { JournalRequestFailureSnapshot } from '../../../../native-chat/agent-session-journal/journal-sql-request-failure-read'
import { MAX_WORKER_MAIL_CUTOFF_ENTRIES } from '../../db/messages/worker-mail-cutoff'
import type { OrchestrationDb } from '../../db/orchestration-db'

const accounts = new WeakMap<OrchestrationDb, Map<string, string | null>>()

export function clearWorkerQuotaAccounts(db: OrchestrationDb): void {
  accounts.get(db)?.clear()
}

export function sameAccountRetries(
  db: OrchestrationDb,
  sessionId: string,
  turnId: string,
  launch: AgentSessionLaunchedAccount | undefined,
  stop: NonNullable<JournalRequestFailureSnapshot['quotaStop']>
): string[] {
  // A late failure may already see a newer launch in the session record.
  if (db.isClosed || !launch || launch.fence !== stop.fence) {
    return []
  }
  let history = accounts.get(db)
  if (!history) {
    history = new Map()
    accounts.set(db, history)
    db.onClose(() => accounts.delete(db))
  }
  const key = (id: string) => JSON.stringify([sessionId, stop.epoch, id])
  const payer = JSON.stringify([launch.accountHome, launch.accountId ?? launch.fence])
  const turn = key(turnId)
  const recorded = history.get(turn)
  // A conflicting replay makes the turn unsafe as evidence for either payer.
  if (recorded !== undefined && recorded !== payer) {
    history.set(turn, null)
    return []
  }
  history.set(turn, payer)
  if (history.size > MAX_WORKER_MAIL_CUTOFF_ENTRIES) {
    const oldest = history.keys().next()
    if (!oldest.done) {
      history.delete(oldest.value)
    }
  }
  const ids: string[] = []
  for (const id of stop.retries) {
    if (history.get(key(id)) !== payer) {
      break
    }
    ids.push(id)
  }
  return ids
}
