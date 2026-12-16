import React from 'react'
import type { RateLimitBucket } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import {
  createPoolGroupLabelIndex,
  formatPoolGroupLabel,
  type GroupedUsagePool
} from '../../../../../shared/agent-usage/display/grouped-usage-pool'
import { compareUsageWindows } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import { formatPoolWindowLabel } from './usage-pool-label'
import { ResetCountdown, UsagePercentValue } from './usage-reading-parts'
import { useTranslate } from '../../../i18n/use-translate'

// Why not `name`: it repeats when agy omits bucket names, so key by length and its occurrence count.
function keyedWindows(
  buckets: readonly RateLimitBucket[]
): { bucket: RateLimitBucket; key: string }[] {
  const seen = new Map<number, number>()
  return [...buckets].sort(compareUsageWindows).map((bucket) => {
    const occurrence = seen.get(bucket.windowMinutes) ?? 0
    seen.set(bucket.windowMinutes, occurrence + 1)
    return { bucket, key: `${bucket.windowMinutes}:${occurrence}` }
  })
}

/** Render named model pools with their window percentages as flex children of the usage segment. */
export function GroupedPoolUsage({
  visibleBuckets,
  allBuckets,
  display,
  now,
  hideGroupName = false
}: {
  visibleBuckets: readonly GroupedUsagePool[]
  allBuckets: readonly RateLimitBucket[]
  display: UsagePercentageDisplay
  now?: number
  /** The provider icon names a lone primary pool; screen readers still get its name. */
  hideGroupName?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const poolLabels = createPoolGroupLabelIndex(allBuckets)
  const groups = new Map<string, RateLimitBucket[]>()
  for (const bucket of visibleBuckets) {
    const buckets = groups.get(bucket.group) ?? []
    buckets.push(bucket)
    groups.set(bucket.group, buckets)
  }
  return (
    <>
      {[...groups].map(([group, buckets], groupIndex) => {
        const windows = keyedWindows(buckets)
        return (
          <React.Fragment key={group}>
            <span
              className={
                hideGroupName
                  ? 'sr-only'
                  : `max-w-[120px] truncate text-2xs text-foreground/60${groupIndex > 0 ? ' ml-1.5' : ''}`
              }
              title={hideGroupName ? undefined : group}
            >
              {formatPoolGroupLabel(group, poolLabels)}
            </span>
            {windows.map(({ bucket, key }, index) => {
              const window = formatPoolWindowLabel(bucket, t, now)
              return (
                <span key={key} className={index > 0 ? 'ml-[5px] tabular-nums' : 'tabular-nums'}>
                  <UsagePercentValue usedPercent={bucket.usedPercent} display={display} />
                  {window ? (
                    <ResetCountdown resetsAt={bucket.resetsAt} now={now} label={window} />
                  ) : null}
                </span>
              )
            })}
          </React.Fragment>
        )
      })}
    </>
  )
}
