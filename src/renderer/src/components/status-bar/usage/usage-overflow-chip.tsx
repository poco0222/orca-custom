import { Ellipsis } from 'lucide-react'
import React from 'react'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { getStatusBarUsageSections } from '../composition/status-bar-usage-sections'
import { formatUsageChipTitle } from './usage-chip-title'

/** The overview button's face: an ellipsis, or "+N" for the chips a narrow bar leaves out. */
export function UsageOverflowChip({
  hidden,
  providerCount,
  display,
  hostLabel
}: {
  hidden: readonly ProviderRateLimits[]
  providerCount: number
  display: UsagePercentageDisplay
  hostLabel?: string
}): React.JSX.Element {
  const t = useTranslate()
  const names = hidden
    .map((p) => formatUsageChipTitle(p, getStatusBarUsageSections(p, 'compact', t)[0], display, t))
    .join(', ')
  return (
    <span
      title={[
        hidden.length > 0
          ? t('auto.components.status.bar.StatusBar.hiddenUsageProviders', 'Also: {{value0}}', {
              value0: names
            })
          : t('auto.components.status.bar.UsageRosterPanel.title', 'Usage'),
        hostLabel
      ]
        .filter(Boolean)
        .join('\n')}
      className={cn(
        'inline-grid h-4 items-center justify-items-center rounded-full border px-1.5 text-2xs font-medium tabular-nums',
        hidden.length > 0
          ? 'border-border text-foreground'
          : 'border-transparent text-muted-foreground'
      )}
    >
      {/* Why: reserve the widest count so the measured width doesn't depend on how many are hidden. */}
      <span aria-hidden="true" className="invisible col-start-1 row-start-1">
        +{providerCount}
      </span>
      <span className="col-start-1 row-start-1">
        {hidden.length > 0 ? `+${hidden.length}` : <Ellipsis aria-hidden="true" size={12} />}
      </span>
    </span>
  )
}
