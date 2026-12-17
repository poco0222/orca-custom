import React, { Suspense } from 'react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useLatchedOpen } from '@/app-shell/root-surfaces/use-latched-open'
import { useLanguageReadiness } from '@/i18n/language-readiness'
import { useAppStoreKey } from '@/store/use-app-store-keys'

const LazyLanguagePackDiscoveryController = lazyWithRetry(
  () =>
    import('./LanguagePackDiscoveryController').then((module) => ({
      default: module.LanguagePackDiscoveryController
    })),
  { reloadKey: 'language-pack-discovery-controller' }
)

export function LanguagePackDiscoveryHost(): React.JSX.Element | null {
  const settingsEligible = useAppStoreKey(
    'settings',
    (settings) =>
      !settings?.languagePackSuggestionShown &&
      settings?.uiLanguage === 'system' &&
      Boolean(settings.pluginSystemEnabled)
  )
  const persistedUIReady = useAppStoreKey('persistedUIReady')
  const detectionStatus = useLanguageReadiness((state) => state.detection?.status)

  const eligible = persistedUIReady && settingsEligible && detectionStatus === 'unsupported'
  const shouldMount = useLatchedOpen(eligible)

  if (!shouldMount) {
    return null
  }
  return (
    <Suspense fallback={null}>
      <LazyLanguagePackDiscoveryController />
    </Suspense>
  )
}
