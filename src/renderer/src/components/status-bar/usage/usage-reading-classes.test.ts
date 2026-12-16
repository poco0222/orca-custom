import { expect, it } from 'vitest'
import { getResetCountdownParts } from './usage-reading-classes'

const NOW = 1_765_000_000_000
const MIN = 60_000
const text = (ms: number | null) =>
  getResetCountdownParts(ms === null ? null : NOW + ms, NOW)
    ?.map(({ value, unit }) => `${value}${unit}`)
    .join('') ?? null

it('draws the shared floored countdown compactly and gives up when due or unknown', () => {
  expect(text(4 * 60 * MIN + 33 * MIN + 59_999)).toBe('4h33m')
  expect(text(59 * MIN + 59_999)).toBe('59m')
  expect(text(60 * MIN)).toBe('1h')
  expect(text((4 * 24 + 5) * 60 * MIN + 4 * MIN)).toBe('4d5h')
  expect(text(24 * 60 * MIN)).toBe('1d')
  expect(text(0)).toBeNull()
  expect(text(null)).toBeNull()
  expect(getResetCountdownParts(Infinity, NOW)).toBeNull()
})
