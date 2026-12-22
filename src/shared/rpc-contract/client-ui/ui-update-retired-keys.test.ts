import { describe, expect, it } from 'vitest'
import { UiUpdate } from './client-ui-params'

describe('ui.set from older clients', () => {
  it('drops retired fields without losing valid changes', () => {
    expect(
      UiUpdate.parse({
        setupGuideSidebarDismissed: true,
        setupGuideBrowserMilestoneMigrated: true,
        setupGuideBrowserMilestoneLegacyComplete: false,
        mobileEmulatorTabIntroDismissed: true,
        mobileEmulatorAgentSetupDismissed: false,
        contextualToursSeenIds: ['browser'],
        contextualToursAutoEligible: true,
        petVisible: true,
        petId: 'old',
        customPets: [{ id: 'old' }],
        petSize: 96,
        sidekickVisible: true,
        sidekickId: 'legacy',
        customSidekicks: [{ id: 'legacy' }],
        sidekickSize: 64,
        sidebarOpen: false,
        groupBy: 'host'
      })
    ).toEqual({ sidebarOpen: false })
  })

  it('still rejects unknown keys and malformed batches', () => {
    expect(UiUpdate.safeParse({ contextualToursSeenIds: [], unknownKey: true }).success).toBe(false)
    expect(UiUpdate.safeParse(Object.assign([], { groupByHost: true })).success).toBe(false)
    expect(UiUpdate.safeParse(null).success).toBe(false)
  })

  it('keeps the rest of the update and never restores Host grouping', () => {
    expect(UiUpdate.parse({ groupByHost: false, groupBy: 'workspace-status' })).toEqual({
      groupBy: 'workspace-status'
    })
    expect(UiUpdate.parse({ groupByHost: true, groupBy: 'host', sidebarOpen: true })).toEqual({
      sidebarOpen: true
    })
  })
})
