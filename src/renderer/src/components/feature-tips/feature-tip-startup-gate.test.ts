import { expect, it } from 'vitest'
import { getDefaultSettings } from '../../../../shared/orca-profiles/constants'
import { getFeatureTipsAppOpenDecision } from './feature-tip-startup-gate'

function decide(overrides: { persistedUIReady: boolean; activeModal?: string }) {
  return getFeatureTipsAppOpenDecision({
    activeModal: 'none',
    cliInstalled: false,
    hasBot: true,
    featureTipsSeenIds: [],
    featureInteractions: {},
    chatUiLaunchTipVariant: 'none',
    promptedThisSession: false,
    settings: getDefaultSettings('/home'),
    webClient: false,
    ...overrides
  })
}

it('waits for persisted UI and for any open modal to close', () => {
  expect(decide({ persistedUIReady: false })).toEqual({ kind: 'skip' })
  expect(decide({ persistedUIReady: true, activeModal: 'settings' })).toEqual({ kind: 'skip' })
  expect(decide({ persistedUIReady: true })).toEqual({
    kind: 'open',
    tipId: 'agent-session-search'
  })
})
