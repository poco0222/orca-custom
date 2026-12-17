import React from 'react'
import {
  getDisplayedUsagePercentage,
  type UsagePercentageDisplay
} from '../../../../../shared/agent-usage/display/usage-percentage-display'
import type { RateLimitWindow } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { useTranslate } from '@/i18n/use-translate'
import { formatBareUsagePercentage } from './usage-percentage-label'
import {
  USAGE_META_CLASS,
  USAGE_VALUE_CLASS,
  getResetCountdownParts
} from './usage-reading-classes'

/** "97%" with the percent sign smaller and dimmer than the number, in any locale's order. */
export function UsagePercentValue({
  usedPercent,
  display
}: {
  usedPercent: number
  display: UsagePercentageDisplay
}): React.JSX.Element {
  const t = useTranslate()
  const text = formatBareUsagePercentage(usedPercent, display, t)
  const value = String(getDisplayedUsagePercentage(usedPercent, display))
  const at = text.indexOf(value)
  const sign = (part: string) =>
    part.trim() ? <span className="text-[0.82em] opacity-[0.78]">{part}</span> : part
  return (
    <span className={USAGE_VALUE_CLASS}>
      {at === -1 ? (
        text
      ) : (
        <>
          {sign(text.slice(0, at))}
          {value}
          {sign(text.slice(at + value.length))}
        </>
      )}
    </span>
  )
}

/**
 * The reset as "4h33m"; screen readers keep the localized `label`.
 * Without a future reset the label itself shows, so "now" and window names stay as before.
 */
export function ResetCountdown({
  resetsAt,
  now,
  label
}: {
  resetsAt: number | null | undefined
  now?: number
  label: string
}): React.JSX.Element {
  const parts = getResetCountdownParts(resetsAt, now)
  if (!parts) {
    return <span className={`ml-1 ${USAGE_META_CLASS}`}>{label}</span>
  }
  return (
    <span className="ml-1 text-3xs">
      <span aria-hidden="true">
        {parts.map(({ value, unit }, index) => (
          <React.Fragment key={unit}>
            <span className={`text-foreground/52${index > 0 ? ' ml-[0.5px]' : ''}`}>{value}</span>
            <span className="ml-[0.5px] text-foreground/52">{unit}</span>
          </React.Fragment>
        ))}
      </span>
      <span className="sr-only">{label}</span>
    </span>
  )
}

/** One window's reading: compact bar or Detailed chip. */
export function WindowLabel({
  w,
  label,
  display,
  showLabel = true,
  labelFirst = false,
  compact = false,
  spaced = false,
  countdown
}: {
  w: RateLimitWindow
  label: string
  display: UsagePercentageDisplay
  showLabel?: boolean
  labelFirst?: boolean
  /** Compact bar: a regular-weight bright number with a smaller unit at 70% of its color. */
  compact?: boolean
  /** Detailed: a later reading in the chip, set apart by space instead of a dot. */
  spaced?: boolean
  /** Detailed: the label is this window's reset (or its length without one), drawn as "4h33m". */
  countdown?: { resetsAt: number | null; now?: number }
}): React.JSX.Element {
  const t = useTranslate()
  const text = formatBareUsagePercentage(w.usedPercent, display, t)
  if (compact) {
    const value = String(getDisplayedUsagePercentage(w.usedPercent, display))
    const at = text.indexOf(value)
    const unit = (part: string) =>
      part.trim() ? <span className="text-[0.82em] opacity-70">{part}</span> : part
    return (
      <span className="tabular-nums">
        {showLabel && labelFirst ? (
          <span className="text-muted-foreground">{`${label} `}</span>
        ) : (
          ''
        )}
        {at === -1 ? (
          <span className="text-foreground">{text}</span>
        ) : (
          <span className="text-foreground">
            {unit(text.slice(0, at))}
            {value}
            {unit(text.slice(at + value.length))}
          </span>
        )}
        {showLabel && !labelFirst ? (
          <span className="text-muted-foreground">{` ${label}`}</span>
        ) : (
          ''
        )}
      </span>
    )
  }
  return (
    <span className={spaced ? 'ml-[5px] tabular-nums' : 'tabular-nums'}>
      {showLabel && labelFirst ? (
        <>
          <span className={USAGE_META_CLASS}>{label}</span>{' '}
        </>
      ) : null}
      <UsagePercentValue usedPercent={w.usedPercent} display={display} />
      {showLabel && !labelFirst && countdown ? (
        <ResetCountdown resetsAt={countdown.resetsAt} now={countdown.now} label={label} />
      ) : showLabel && !labelFirst ? (
        <>
          {' '}
          <span className={USAGE_META_CLASS}>{label}</span>
        </>
      ) : null}
    </span>
  )
}
