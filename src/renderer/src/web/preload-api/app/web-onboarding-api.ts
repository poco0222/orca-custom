import type { PreloadApi } from '../../../../../preload/api-types'

export function createWebOnboardingApi(): Partial<PreloadApi> {
  return {
    onboarding: {
      // Why: the browser client has no profile from before Chat UI left Experimental.
      getChatUiLaunchTipVariant: () => Promise.resolve('none')
    }
  }
}
