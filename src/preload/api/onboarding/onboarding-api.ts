import type { ChatUiLaunchTipVariant } from '../../../shared/feature-education/chat-ui-launch-tip-audience'

export type OnboardingApi = {
  /** Fixed from the profile saved before Chat UI left Experimental. */
  getChatUiLaunchTipVariant: () => Promise<ChatUiLaunchTipVariant>
}
