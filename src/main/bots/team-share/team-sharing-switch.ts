// The personal build ignores team sharing flags on the signed-in account.
import { unshippedTestSwitchOn } from '../../../shared/app-lifecycle/unshipped-test-switch'
const TEAM_SHARING_TEST_SWITCH = 'ORCA_TEST_TEAM_SHARING'

export function teamSharingOn(): boolean {
  return teamSharingForcedForRigs()
}

/** A dev build's forced switch: a rig has no Orca Cloud to answer that it takes shares. */
export function teamSharingForcedForRigs(): boolean {
  return unshippedTestSwitchOn(TEAM_SHARING_TEST_SWITCH)
}

export function onTeamSharingSwitched(_listener: (on: boolean) => void): () => void {
  return () => {}
}
