import type { UISlice, UISliceSet } from './ui-slice-contract'
import { mergeFeatureInteractionState } from './ui-slice-hydration-values'
import type { FeatureInteractionState } from '../../../../../shared/feature-education/interactions/feature-interactions'
import { getFeatureTipSeenId } from '../../../../../shared/feature-education/feature-tips'

export function createUiFeatureActions(set: UISliceSet): Partial<UISlice> {
  return {
    featureTipsSeenIds: [],
    markFeatureTipsSeen: (ids) =>
      set((s) => {
        if (ids.length === 0) {
          return s
        }
        const current = new Set(s.featureTipsSeenIds)
        let changed = false
        for (const id of ids) {
          for (const seenId of [id, getFeatureTipSeenId(id, s.settings?.telemetry)]) {
            if (!current.has(seenId)) {
              current.add(seenId)
              changed = true
            }
          }
        }
        if (!changed) {
          return s
        }
        const next = [...current]
        window.api.ui.set({ featureTipsSeenIds: next }).catch(console.error)
        return { featureTipsSeenIds: next }
      }),
    chatUiLaunchTipVariant: null,
    setChatUiLaunchTipVariant: (variant) => set({ chatUiLaunchTipVariant: variant }),
    featureInteractions: {},
    workspaceBoardUsedBeforeLaunch: null,
    recordFeatureInteraction: (id) => {
      let persistPromise = Promise.resolve()
      set((s) => {
        if (!s.persistedUIReady) {
          return s
        }
        const existing = s.featureInteractions[id]
        const next: FeatureInteractionState = {
          ...s.featureInteractions,
          [id]: {
            firstInteractedAt: existing?.firstInteractedAt ?? Date.now(),
            interactionCount: (existing?.interactionCount ?? 0) + 1
          }
        }
        if (typeof window !== 'undefined') {
          const recordInteraction = window.api.ui.recordFeatureInteraction
          const persist = recordInteraction
            ? recordInteraction(id).then((ui) => {
                set((current) => ({
                  featureInteractions: mergeFeatureInteractionState(
                    current.featureInteractions,
                    ui.featureInteractions
                  )
                }))
              })
            : window.api.ui.set({ featureInteractions: next })
          persistPromise = persist.catch(console.error)
        }
        return { featureInteractions: next }
      })
      return persistPromise
    }
  }
}
