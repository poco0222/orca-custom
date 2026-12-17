import { expect, it } from 'vitest'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { getStatusBarUsageSections } from './status-bar-usage-sections'

const bucket = (name: string, usedPercent: number) => ({
  name,
  usedPercent,
  windowMinutes: 0,
  resetsAt: null,
  resetDescription: null
})

it('shows a Copilot Free chat headline in Detailed mode when there is no AIC bucket (#56769)', () => {
  const free: ProviderRateLimits = {
    provider: 'copilot',
    status: 'ok',
    session: null,
    weekly: null,
    monthly: null,
    buckets: [bucket('Chat', 10), bucket('Completions', 2)],
    updatedAt: 1,
    error: null
  }
  expect(
    getStatusBarUsageSections(free, 'verbose').map((s) => [s.label, s.window.usedPercent])
  ).toEqual([['Chat', 10]])
})

it('keeps the shared fixed-window label when a verbose reset timestamp is invalid', () => {
  const usage: ProviderRateLimits = {
    provider: 'claude',
    status: 'ok',
    session: null,
    weekly: { ...bucket('Weekly', 10), windowMinutes: 10_080, resetsAt: Infinity },
    updatedAt: 1,
    error: null
  }
  const frenchWeek = (_key: string, fallback: string): string =>
    fallback === 'wk' ? 'sem.' : fallback
  expect(getStatusBarUsageSections(usage, 'verbose', frenchWeek)[0]?.label).toBe('wk')
})

it('keeps Detailed Antigravity to its Gemini pools and never falls back to third-party ones', () => {
  const pool = (id: string, group: string, windowMinutes: number) => ({
    ...bucket(`${group} ${windowMinutes}`, 40),
    id,
    group,
    windowMinutes
  })
  const agy = (buckets: ProviderRateLimits['buckets']): ProviderRateLimits => ({
    provider: 'antigravity',
    status: 'ok',
    session: null,
    weekly: null,
    buckets,
    updatedAt: 1,
    error: null
  })
  const thirdParty = [pool('3p-5h', 'Claude and GPT models', 300)]
  const ids = (p: ProviderRateLimits) =>
    getStatusBarUsageSections(p, 'verbose').map((s) => ('id' in s.window ? s.window.id : s.label))

  expect(ids(agy([...thirdParty, pool('gemini-5h', 'Gemini models', 300)]))).toEqual(['gemini-5h'])
  expect(ids(agy(thirdParty))).toEqual([])
  // Ungrouped readings from older agy builds keep their own rows.
  expect(ids(agy([bucket('Flash', 10)]))).toEqual(['Flash'])
})
