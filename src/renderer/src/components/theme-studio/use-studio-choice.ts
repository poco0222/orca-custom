import { useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import {
  STUDIO_PALETTES,
  type StudioPalette,
  type StudioThemeSettings
} from '../../../../shared/settings/studio-theme'
import { applyDocumentTheme, resolveDocumentTheme } from '@/app-shell/appearance/document-theme'
import { resolveStudioTheme } from '@/app-shell/appearance/studio-theme'
import { useSystemPrefersDark } from '@/hooks/theme/use-system-prefers-dark'
import { useTranslate } from '@/i18n/use-translate'
import { appStoreActions } from '@/store/actions'
import { useAppStore } from '@/store/index'
import { useShallow } from '@/store/shallow'
import { useAppStoreKey } from '@/store/use-app-store-keys'

export type StudioMode = 'dark' | 'light'
export type StudioChoice = StudioThemeSettings & Pick<GlobalSettings, 'theme'>

export function studioPaletteMode(id: StudioPalette): StudioMode | undefined {
  return STUDIO_PALETTES.find((palette) => palette.id === id)?.mode
}

/** One mode's studio color, or null while that mode keeps its original look. */
export function studioPin(
  settings: StudioThemeSettings | null | undefined,
  mode: StudioMode
): StudioPalette | null {
  return resolveStudioTheme(settings, mode === 'dark')?.palette ?? null
}

function paintPalette(id: StudioPalette | null, mode: StudioMode): void {
  const { dataset } = document.documentElement
  if (!id || !dataset.studio || dataset.palette === id) {
    return
  }
  // Also holds color transitions for two frames, so the whole window changes at once.
  applyDocumentTheme(mode)
  dataset.palette = id
}

/** Reads and writes the studio choice; `trying` is painted on the document and never saved. */
export function useStudioChoice(trying: StudioPalette | null): {
  choice: StudioChoice
  mode: StudioMode
  choose: (changes: Partial<StudioChoice>) => Promise<void>
} {
  const t = useTranslate()
  const saved = useAppStoreKey(
    'settings',
    useShallow((settings): StudioChoice => ({
      theme: settings?.theme ?? 'system',
      studioFinish: settings?.studioFinish,
      studioDark: settings?.studioDark,
      studioLight: settings?.studioLight
    }))
  )
  const [unsaved, setUnsaved] = useState<Partial<StudioChoice> | null>(null)
  const queued = useRef<Partial<StudioChoice> | null>(null)
  const writing = useRef(false)
  const systemDark = useSystemPrefersDark()
  const modeOf = (theme: GlobalSettings['theme']): StudioMode =>
    theme === 'system' ? (systemDark ? 'dark' : 'light') : theme

  const choice = { ...saved, ...unsaved }
  const mode = modeOf(choice.theme)
  const savedMode = modeOf(saved.theme)
  const savedPin = studioPin(saved, savedMode)
  const preview =
    trying && studioPaletteMode(trying) === savedMode
      ? trying
      : unsaved && mode === savedMode
        ? studioPin(choice, mode)
        : null

  const previewing = useRef(false)
  useLayoutEffect(() => {
    if (!preview && !previewing.current) {
      return
    }
    previewing.current = preview !== null
    // Without a saved color the original look is on screen, and it is not touched.
    paintPalette(savedPin && (preview ?? savedPin), savedMode)
  }, [preview, savedPin, savedMode])
  // Layout, so a color on trial is gone before the closing panel fades.
  useLayoutEffect(
    () => () => {
      if (previewing.current) {
        previewing.current = false
        const { settings } = useAppStore.getState()
        const now = resolveDocumentTheme(settings?.theme ?? 'system') ? 'dark' : 'light'
        paintPalette(studioPin(settings, now), now)
      }
    },
    []
  )

  // One write at a time; choices made meanwhile merge into the next, so the last one wins.
  const choose = async (changes: Partial<StudioChoice>): Promise<void> => {
    setUnsaved((current) => ({ ...current, ...changes }))
    queued.current = { ...queued.current, ...changes }
    if (writing.current) {
      return
    }
    writing.current = true
    let next = takeQueued(queued)
    while (next) {
      try {
        await appStoreActions.updateSettingsOrThrow(next)
        next = takeQueued(queued)
      } catch {
        const later = takeQueued(queued)
        next = later && { ...next, ...later }
        if (!later) {
          toast.error(
            t(
              'auto.components.settings.PluginThemeUseNow.saveFailed',
              'Could not save the theme. Try again.'
            )
          )
        }
      }
    }
    writing.current = false
    setUnsaved(null)
  }

  return { choice, mode, choose }
}

function takeQueued(queued: { current: Partial<StudioChoice> | null }) {
  const next = queued.current
  queued.current = null
  return next
}
