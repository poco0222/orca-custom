import { memo, Suspense } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useHandToBotRequest } from '@/components/bots/hand-to-bot/hand-to-bot-open'
import { useSharedBotPendingBot } from '@/lib/shared-bot-pending-open'
import {
  clampRightSidebarPanelWidth,
  selectRightSidebarActivityBarWidth
} from '@/components/right-sidebar/layout/right-sidebar-width'
import type { AppChromeLayout } from './chrome/use-app-chrome-layout'

const HandToBotFlow = lazy(() =>
  import('../components/bots/hand-to-bot/HandToBotFlow').then((module) => ({
    default: module.HandToBotFlow
  }))
)
const BotTemplatesDialog = lazy(() => import('../components/bots/templates/BotTemplatesDialog'))
const GitHubInstallMount = lazy(() =>
  import('../components/bots/github/GitHubInstallMount').then((module) => ({
    default: module.GitHubInstallMount
  }))
)
const NativeChatLoadingCue = lazy(() =>
  import('../components/native-chat/host-access/NativeChatLoadingCue').then((module) => ({
    default: module.NativeChatLoadingCue
  }))
)

function BotTemplatesMount(): React.JSX.Element | null {
  const open = useAppStoreKey('activeModal', (activeModal) => activeModal === 'bot-templates')
  return open ? (
    <Suspense fallback={null}>
      <BotTemplatesDialog />
    </Suspense>
  ) : null
}

function HandToBotMount(): React.JSX.Element | null {
  const request = useHandToBotRequest()
  return request ? (
    <Suspense fallback={null}>
      <HandToBotFlow key={request.key} request={request} />
    </Suspense>
  ) : null
}

export function SharedBotPendingPageHost(): React.JSX.Element | null {
  return useSharedBotPendingBot() ? (
    <div className="absolute inset-0 z-[5] bg-background" data-shared-bot-pending-page="">
      <Suspense fallback={null}>
        <NativeChatLoadingCue />
      </Suspense>
    </div>
  ) : null
}

/** Reserves the open sidebar's width while the lazy chunk resolves so panes do not shift. */
export function RightSidebarLoadingFallback({
  layout
}: {
  layout: Pick<AppChromeLayout, 'appRailWidth' | 'showSidebar' | 'sidebarOpen' | 'sidebarWidth'>
}): React.JSX.Element {
  const savedWidth = useAppStoreKey('rightSidebarWidth')
  const activityBarPosition = useAppStoreKey('activityBarPosition')
  const activityBarWidth = selectRightSidebarActivityBarWidth({ activityBarPosition })
  const leftColumnWidth =
    layout.appRailWidth + (layout.showSidebar && layout.sidebarOpen ? layout.sidebarWidth : 0)
  const panelWidth = clampRightSidebarPanelWidth(
    savedWidth,
    typeof window !== 'undefined' ? window.innerWidth : null,
    activityBarWidth + leftColumnWidth
  )
  return (
    <div
      data-right-sidebar-open=""
      className="relative flex-shrink-0 flex flex-row bg-app-canvas overflow-hidden"
      style={{ width: panelWidth + activityBarWidth }}
    />
  )
}

// Requests arrive through each dialog's own subscription, independently of page layout.
export const BotDialogMounts = memo(function BotDialogMounts(): React.JSX.Element {
  return (
    <>
      <BotTemplatesMount />
      <HandToBotMount />
      <Suspense fallback={null}>
        <GitHubInstallMount />
      </Suspense>
    </>
  )
})
