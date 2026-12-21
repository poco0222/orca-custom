import { describe, expect, it } from 'vitest'
import { terminalUrlPreviewPolicy } from './terminal-url-preview-policy'

const known = new Set(['acme', 'ghe.example.com/platform'])
const classify = (href: string, sourceKind: 'local' | 'runtime' | 'ssh' = 'local') =>
  terminalUrlPreviewPolicy(href, { sourceKind, isKnownOwner: (owner) => known.has(owner) })

describe('terminalUrlPreviewPolicy', () => {
  it('keeps every refused URL local and redacts its path, query and credentials', () => {
    const refused = [
      ['http://localhost:3000/app', 'private'],
      ['http://127.0.0.1/admin', 'private'],
      ['http://[::1]:8080/', 'private'],
      ['http://nas.local/share', 'private'],
      ['http://intranet/wiki', 'private'],
      ['https://user:hunter2@example.com/page', 'sensitive'],
      ['https://example.com/search?q=secret', 'sensitive'],
      ['https://example.com/docs#token=abc', 'sensitive'],
      ['https://example.com/reset-password/9f8e7d', 'sensitive'],
      ['https://example.com/login/oauth/authorize', 'sensitive'],
      ['https://hooks.slack.com/services/T000/B000/XXXXXXXX', 'sensitive'],
      ['https://discord.com/api/webhooks/123/abc', 'sensitive'],
      ['https://example.com/invite/team', 'sensitive'],
      ['https://example.com/files/ghp_aBcDeFgHiJkLmNoPqRsTuVwXyZ012345', 'sensitive'],
      ['https://example.com/s/Zx9Qk2Lm8Np4Rt6Vw', 'sensitive'],
      ['https://example.com/k/0123456789abcdef0123456789abcdef', 'sensitive'],
      ['https://example.com/u/jane@example.org', 'sensitive'],
      ['https://accounts.google.com/o/x', 'sensitive'],
      ['https://github.com/stranger/tool/issues/7', 'unknownOwner']
    ] as const
    for (const [href, reason] of refused) {
      const policy = classify(href)
      expect(policy, href).toMatchObject({ kind: 'local', reason })
      const shown = policy.kind === 'local' ? policy.display : ''
      expect(shown).not.toMatch(/hunter2|secret|token=|ghp_|Zx9Q|jane@|0123456789abcdef/)
    }
  })

  it('previews ordinary public pages and known GitHub items', () => {
    expect(classify('https://example.com/blog/a-long-article-title-for-2024')).toEqual({
      kind: 'preview',
      github: null
    })
    expect(
      classify('https://github.com/acme/app/commit/0123456789abcdef0123456789abcdef01234567')
    ).toMatchObject({ kind: 'preview' })
    expect(classify('https://github.com/Acme/app/pull/42', 'runtime')).toMatchObject({
      kind: 'preview',
      github: { number: 42, type: 'pr' }
    })
    expect(classify('https://ghe.example.com/platform/api/issues/3')).toMatchObject({
      kind: 'preview',
      github: { type: 'issue' }
    })
  })

  it('waits for the user before a direct SSH terminal fetches from this machine', () => {
    expect(classify('https://example.com/blog', 'ssh')).toMatchObject({ kind: 'manual' })
    expect(classify('http://localhost:3000/', 'ssh')).toMatchObject({ kind: 'local' })
  })

  it('ignores anything that is not a web URL', () => {
    expect(classify('file:///etc/passwd')).toEqual({ kind: 'none' })
    expect(classify('not a url')).toEqual({ kind: 'none' })
  })
})
