import { describe, expect, it } from 'vitest'
import { translate } from '@/i18n/i18n'
import type { RateLimitBucket } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { formatPoolWindowLabel } from './usage-pool-label'

const NOW = 1_765_000_000_000

function pool(resetsAt: number | null, usedPercent = 90): RateLimitBucket {
  return {
    name: 'Gemini 5h',
    group: 'Gemini',
    usedPercent,
    windowMinutes: 300,
    resetsAt,
    resetDescription: null
  }
}

describe('formatPoolWindowLabel', () => {
  it('counts down a known reset in place of the window name at any level', () => {
    expect(formatPoolWindowLabel(pool(NOW + 47 * 60_000), translate, NOW)).toBe('47m')
    expect(formatPoolWindowLabel(pool(NOW + 47 * 60_000, 10), translate, NOW)).toBe('47m')
    expect(formatPoolWindowLabel(pool(0), translate, NOW)).toBe('now')
  })

  it.each([null, Number.NaN, Infinity, 8.64e15 + 1])(
    'keeps the window name for reset %s',
    (resetsAt) => {
      expect(formatPoolWindowLabel(pool(resetsAt), translate, NOW)).toBe('5h')
    }
  )
})
