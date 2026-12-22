import { describe, expect, it } from 'vitest'
import { buildSettingsNavigationMetadata } from './build-settings-navigation-metadata'
import {
  isSettingsNavigationTarget,
  resolveRetiredSettingsTarget
} from './settings-navigation-types'

describe('retired settings panes', () => {
  it('sends old phone and shared-link targets to where access is revoked', () => {
    for (const pane of ['mobile', 'shared-links'] as const) {
      expect(isSettingsNavigationTarget({ pane, repoId: null })).toBe(true)
      expect(resolveRetiredSettingsTarget({ pane, repoId: null, sectionId: 'old' })).toEqual({
        pane: 'privacy',
        repoId: null
      })
    }
    const ssh = { pane: 'ssh', repoId: null } as const
    expect(resolveRetiredSettingsTarget(ssh)).toBe(ssh)
  })

  it.each([false, true])(
    'lists neither pane, and keeps SSH and servers (web: %s)',
    (isWebClient) => {
      const ids = buildSettingsNavigationMetadata({
        isMac: true,
        isWindows: false,
        isWebClient,
        repos: []
      }).map(({ id }) => id)
      expect(ids).not.toContain('mobile')
      expect(ids).not.toContain('shared-links')
      expect(ids).toContain('servers')
      expect(ids.includes('ssh')).toBe(!isWebClient)
    }
  )
})
