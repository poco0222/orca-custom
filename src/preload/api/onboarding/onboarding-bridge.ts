import { ipcRenderer } from 'electron'
import type { ChatUiLaunchTipVariant } from '../../../shared/feature-education/chat-ui-launch-tip-audience'
import type { PreloadApi } from '../../api-types'

export const onboardingApi = {
  getChatUiLaunchTipVariant: (): Promise<ChatUiLaunchTipVariant> =>
    ipcRenderer.invoke('onboarding:getChatUiLaunchTipVariant')
} satisfies PreloadApi['onboarding']
