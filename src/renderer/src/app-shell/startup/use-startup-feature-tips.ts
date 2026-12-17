import { useEffect, useMemo, useRef, useState } from 'react'
import {
  getFeatureTipsAppOpenDecision,
  isCliFeatureTipCompleted
} from '../../components/feature-tips/feature-tip-startup-gate'
import {
  shouldSuppressAutomaticChatUiLaunchTip,
  trackChatUiFeatureTipExposure,
  trackChatUiFeatureTipShown,
  trackCmdJPaletteFeatureTipShown,
  trackOrcaCliFeatureTipShown
} from '../../components/feature-tips/feature-tip-telemetry'
import { useAppStore } from '@/store'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { isMainWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { isWebClientLocation } from '../platform/web-client-location'
import { useBotsEnabled, useHasBot } from '../../lib/bot-catalog'
import { appStoreActions } from '@/store/actions'

export type StartupFeatureTips = ReturnType<typeof useStartupFeatureTips>

/** Opens at most one pending feature tip per launch once persisted UI state is known. */
export function useStartupFeatureTips() {
  const [featureTipCliInstalled, setFeatureTipCliInstalled] = useState<boolean | null>(null)
  const [chatUiHereCornerCardOpen, setChatUiHereCornerCardOpen] = useState(false)
  const promptedThisSessionRef = useRef(false)

  const activeModal = useAppStoreKey('activeModal')
  const settings = useAppStoreKey('settings')
  const persistedUIReady = useAppStoreKey('persistedUIReady')
  const featureTipsSeenIds = useAppStoreKey('featureTipsSeenIds')
  const featureInteractions = useAppStoreKey('featureInteractions')
  const chatUiLaunchTipVariant = useAppStoreKey('chatUiLaunchTipVariant')
  const botsEnabled = useBotsEnabled()
  const needsBotTipCheck =
    botsEnabled &&
    !isWebClientLocation() &&
    persistedUIReady &&
    !featureTipsSeenIds.includes('bots-teammate')
  const hasBot = useHasBot(needsBotTipCheck)
  const actions = appStoreActions

  useEffect(() => {
    if (!persistedUIReady) {
      return
    }

    let cancelled = false
    void window.api.cli
      .getInstallStatus()
      .then((status) => {
        if (cancelled) {
          return
        }
        setFeatureTipCliInstalled(isCliFeatureTipCompleted(status))
      })
      .catch(() => {
        if (!cancelled) {
          setFeatureTipCliInstalled(true)
        }
      })

    return () => {
      cancelled = true
    }
  }, [persistedUIReady])

  useEffect(() => {
    if (!persistedUIReady) {
      return
    }

    let cancelled = false
    void window.api.onboarding
      .getChatUiLaunchTipVariant()
      .then((variant) => {
        if (!cancelled) {
          actions.setChatUiLaunchTipVariant(variant)
        }
      })
      .catch(() => {
        // Fail closed without holding other tips behind this read.
        if (!cancelled) {
          actions.setChatUiLaunchTipVariant('none')
        }
      })

    return () => {
      cancelled = true
    }
  }, [actions, persistedUIReady])

  useEffect(() => {
    if (!isMainWindow()) {
      return
    }
    const featureTipsDecision = getFeatureTipsAppOpenDecision({
      activeModal,
      cliInstalled: featureTipCliInstalled,
      hasBot,
      featureTipsSeenIds: useAppStore.getState().featureTipsSeenIds,
      featureInteractions,
      chatUiLaunchTipVariant,
      persistedUIReady,
      promptedThisSession: promptedThisSessionRef.current,
      settings,
      webClient: isWebClientLocation(),
      botsEnabled
    })

    if (featureTipsDecision.kind !== 'open') {
      return
    }

    if (featureTipsDecision.tipId === 'chat-ui-here' && chatUiLaunchTipVariant) {
      trackChatUiFeatureTipExposure(chatUiLaunchTipVariant, settings ?? null)
      if (shouldSuppressAutomaticChatUiLaunchTip(settings ?? null)) {
        // Suppressed profiles leave this launch available for the next pending tip.
        actions.markFeatureTipsSeen(['chat-ui-here'])
        return
      }
    }

    promptedThisSessionRef.current = true
    if (featureTipsDecision.tipId === 'orca-cli') {
      trackOrcaCliFeatureTipShown('app_open')
    } else if (featureTipsDecision.tipId === 'cmd-j-palette') {
      trackCmdJPaletteFeatureTipShown('app_open')
    } else if (featureTipsDecision.tipId === 'chat-ui-here' && chatUiLaunchTipVariant) {
      trackChatUiFeatureTipShown(chatUiLaunchTipVariant)
    }
    // Mark seen when shown so a crash before dismissal cannot repeat the tip.
    actions.markFeatureTipsSeen([featureTipsDecision.tipId])
    if (featureTipsDecision.tipId === 'chat-ui-here' && chatUiLaunchTipVariant === 'chat-ui-off') {
      // Terminal-default profiles get the nonblocking card; chat users still acknowledge the modal.
      setChatUiHereCornerCardOpen(true)
      return
    }
    actions.openModal('feature-tips', {
      source: 'app_open',
      tipId: featureTipsDecision.tipId
    })
  }, [
    activeModal,
    actions,
    botsEnabled,
    chatUiLaunchTipVariant,
    featureTipCliInstalled,
    featureInteractions,
    featureTipsSeenIds,
    hasBot,
    persistedUIReady,
    settings
  ])

  return useMemo(
    () => ({ chatUiHereCornerCardOpen, setChatUiHereCornerCardOpen }),
    [chatUiHereCornerCardOpen]
  )
}
