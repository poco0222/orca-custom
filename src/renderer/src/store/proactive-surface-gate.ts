import type { AppState } from './types'

/** A modal already owns attention, so proactive nudges must wait. */
export function selectProactiveSurfaceBusy(s: Pick<AppState, 'activeModal'>): boolean {
  return s.activeModal !== 'none'
}
