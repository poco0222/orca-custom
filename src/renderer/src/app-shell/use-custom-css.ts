import { CUSTOM_BUILD } from '../../../shared/custom-build'
import { useEffect } from 'react'
import type { CustomCssSnapshot } from '../../../shared/custom-css'
import { applyCustomCssSheet, buildCustomCssSheet } from '@/lib/custom-css-sheet'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useAppStoreKey } from '@/store/use-app-store-keys'

/** Applies `custom.css` to this window while the setting is on, following edits live. */
export function useCustomCss(): void {
  const enabled = useAppStoreKey('settings', (settings) => settings?.customCssEnabled === true)

  useEffect(() => {
    // Why: the paired web client cannot reach the host's profile folder.
    if (!CUSTOM_BUILD || !enabled || isWebClientLocation()) {
      return
    }
    let disposed = false
    let appliedCss: string | null = null
    const apply = (snapshot: CustomCssSnapshot | undefined): void => {
      if (disposed || !snapshot || snapshot.css === appliedCss) {
        return
      }
      appliedCss = snapshot.css
      applyCustomCssSheet(document, snapshot.css ? buildCustomCssSheet(snapshot.css) : null)
    }
    let receivedChange = false
    const offChanged = window.api.customCss.onChanged((snapshot) => {
      receivedChange = true
      apply(snapshot)
    })
    void Promise.resolve(window.api.customCss.get())
      .then((snapshot) => {
        if (!receivedChange) {
          apply(snapshot)
        }
      })
      .catch((error: unknown) => console.warn('[custom-css] failed to load', error))
    return () => {
      disposed = true
      offChanged()
      applyCustomCssSheet(document, null)
    }
  }, [enabled])
}
