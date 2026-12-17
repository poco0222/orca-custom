import { WORK_ID } from '../../../claude-accounts/runtime-auth/primary-claude'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
export function hasClaudeSlotRoom(
  reading: ProviderRateLimits | null | undefined,
  work: boolean,
  now: number
) {
  const meta = reading?.usageMetadata
  return (
    !!reading &&
    reading.status === 'ok' &&
    meta?.readingAccount?.runtime === 'host' &&
    meta.readingAccount.accountId === (work ? WORK_ID : null) &&
    (meta.source === 'oauth' || meta.source === 'live-session') &&
    !(meta.retryAtMs && meta.retryAtMs > now) &&
    now >= reading.updatedAt &&
    now - reading.updatedAt <= 300_000 &&
    !!reading.session &&
    !!reading.weekly &&
    [reading.session, reading.weekly, reading.monthly, reading.fableWeekly].every(
      (w) =>
        !w ||
        (w.usedPercent >= 0 && w.usedPercent < 100 && (w.resetsAt == null || w.resetsAt > now))
    )
  )
}
