import {
  formatResetDuration,
  validResetAt
} from '../../../../../shared/agent-usage/rate-limits/rate-limit-reset-format'

/** Detailed chips: a bright percentage beside its reset or window in smaller, dimmer type. */
export const USAGE_VALUE_CLASS = 'font-medium text-foreground'
export const USAGE_META_CLASS = 'text-3xs text-foreground/65'

export type ResetCountdownPart = { value: number; unit: 'm' | 'h' | 'd' }

/** "4h33m" pieces from the shared floored-duration rule; null once due or without a valid reset. */
export function getResetCountdownParts(
  resetsAt: number | null | undefined,
  now: number = Date.now()
): ResetCountdownPart[] | null {
  const at = validResetAt(resetsAt)
  if (at === null) {
    return null
  }
  const parts: ResetCountdownPart[] = []
  const text = formatResetDuration(at - now, (value, unit) => {
    parts.push({ value, unit: unit === 'minute' ? 'm' : unit === 'hour' ? 'h' : 'd' })
    return ''
  })
  return text === 'now' ? null : parts
}
