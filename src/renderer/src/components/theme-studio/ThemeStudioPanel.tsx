import { useEffect, useRef, useState } from 'react'
import type React from 'react'
import {
  STUDIO_PALETTES,
  type StudioFinish,
  type StudioPalette
} from '../../../../shared/settings/studio-theme'
import { useTranslate } from '@/i18n/use-translate'
import { studioFinishName, studioPaletteName } from './studio-labels'
import { useThemeStudioOpen } from './theme-studio-open'
import { usePanelDismissal } from './use-panel-dismissal'
import { usePanelLeave } from './use-panel-leave'
import {
  studioPaletteMode,
  studioPin,
  useStudioChoice,
  type StudioChoice,
  type StudioMode
} from './use-studio-choice'

export const THEME_STUDIO_PANEL_ID = 'theme-studio-panel'
const COLUMNS = 4
const LAST_ROW = Math.ceil(STUDIO_PALETTES.length / COLUMNS) - 1
// A color is tried on only after the pointer or the keyboard has rested on it this long.
const DWELL_MS = 120
const SLOTS = { dark: 'studioDark', light: 'studioLight' } as const
// What each finish opens on in a mode that has no color yet.
const FIRST: Record<StudioFinish, Record<StudioMode, StudioPalette>> = {
  glass: { dark: 'fjord', light: 'moon' },
  ade: { dark: 'noir', light: 'cashmere' }
}
const FINISHES = ['glass', 'ade'] as const
const THEMES = ['system', 'dark', 'light'] as const

function waveStyle(index: number): React.CSSProperties & Record<'--wave', number> {
  const fromRight = COLUMNS - 1 - (index % COLUMNS)
  return { '--wave': fromRight + LAST_ROW - Math.floor(index / COLUMNS) }
}

export function ThemeStudioPanel({
  hostRef,
  title
}: {
  hostRef: React.RefObject<HTMLDivElement | null>
  title: string
}): React.JSX.Element {
  const t = useTranslate()
  const gridRef = useRef<HTMLDivElement>(null)
  const [trying, setTrying] = useState<StudioPalette | null>(null)
  // What is on trial, or will be once the wait is over; moving within one tile keeps its wait running.
  const nextTry = useRef<StudioPalette | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const [focused, setFocused] = useState<StudioPalette | null>(null)
  const [lastPins, setLastPins] = useState<Partial<Record<StudioMode, StudioPalette>>>({})
  const { choice, mode, choose } = useStudioChoice(trying)

  const pin = studioPin(choice, mode)
  const finish = choice.studioFinish ?? 'glass'
  const last = lastPins[mode]
  const start = pin ?? last ?? FIRST[finish][mode]
  const shown = pin && trying && studioPaletteMode(trying) === mode ? trying : pin
  const modeNames = {
    system: t('auto.components.settings.AppearancePane.fb0e0b4453', 'System'),
    dark: t('auto.components.settings.AppearancePane.7d26ccabe8', 'Dark'),
    light: t('auto.components.settings.AppearancePane.fd89b5487c', 'Light')
  }
  const original = t('settings.appearance.studioTheme.original', 'Original')

  const settle = (): void => {
    window.clearTimeout(timer.current)
    nextTry.current = null
    setTrying(null)
  }
  const attempt = (id: StudioPalette | null): void => {
    // Only the mode on screen is tried on, and only over a studio color; the rest waits for a click.
    const wanted = pin && id && studioPaletteMode(id) === mode ? id : null
    if (wanted === nextTry.current) {
      return
    }
    nextTry.current = wanted
    window.clearTimeout(timer.current)
    if (wanted !== trying) {
      timer.current = window.setTimeout(() => setTrying(wanted), DWELL_MS)
    }
  }
  const apply = (changes: Partial<StudioChoice>): void => {
    settle()
    void choose(changes)
  }

  const pickPalette = (id: StudioPalette, paletteMode: StudioMode): void =>
    apply({
      studioFinish: finish,
      [SLOTS[paletteMode]]: id,
      // A color of the mode on screen leaves the setting alone, so System stays System.
      ...(paletteMode === mode ? {} : { theme: paletteMode })
    })
  const pickFinish = (next: StudioFinish): void =>
    apply({
      studioFinish: next,
      ...(pin ? {} : { [SLOTS[mode]]: last ?? FIRST[next][mode] })
    })
  const switchBack = (): void => {
    if (pin) {
      setLastPins({ ...lastPins, [mode]: pin })
      apply({ [SLOTS[mode]]: null })
    } else if (last) {
      apply({ studioFinish: finish, [SLOTS[mode]]: last })
    }
  }

  usePanelDismissal(hostRef, settle)
  const panelRef = usePanelLeave(hostRef)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => {
    if (useThemeStudioOpen.getState().byKeyboard) {
      gridRef.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus()
    }
  }, [])

  const onGridKeyDown = (event: React.KeyboardEvent): void => {
    const tiles = [...(gridRef.current?.querySelectorAll<HTMLElement>('[data-swatch]') ?? [])]
    const at = event.target instanceof HTMLElement ? tiles.indexOf(event.target) : -1
    const to = new Map([
      ['ArrowRight', at + 1],
      ['ArrowLeft', at - 1],
      ['ArrowDown', at + COLUMNS],
      ['ArrowUp', at - COLUMNS],
      ['Home', 0],
      ['End', tiles.length - 1]
    ]).get(event.key)
    if (to === undefined || at === -1) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    tiles[to]?.focus()
  }

  const status = !pin
    ? t('settings.appearance.studioTheme.pickHint', 'Pick a color to turn it on')
    : shown !== pin
      ? t('settings.appearance.studioTheme.trying', 'Trying it on. Click to keep')
      : choice.theme === 'system'
        ? t('settings.appearance.studioTheme.followsSystem', 'Follows system, now {{mode}}', {
            mode: modeNames[mode]
          })
        : modeNames[mode]

  return (
    <section ref={panelRef} id={THEME_STUDIO_PANEL_ID} role="dialog" aria-label={title}>
      <header>
        <p>
          <strong className="truncate">{shown ? studioPaletteName(shown, t) : original}</strong>
          <span className="truncate">{status}</span>
        </p>
        <div
          data-ts-finishes=""
          role="group"
          aria-label={t('settings.appearance.studioTheme.finishLabel', 'Finish')}
        >
          {FINISHES.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={pin !== null && finish === id}
              onClick={() => pickFinish(id)}
            >
              {studioFinishName(id, t)}
            </button>
          ))}
        </div>
      </header>
      <div
        ref={gridRef}
        data-ts-grid=""
        role="group"
        aria-label={title}
        onKeyDown={onGridKeyDown}
        // Back to the tile the keyboard is on, if any; otherwise to the saved color.
        onPointerLeave={(event) => {
          const tile = event.currentTarget.querySelector<HTMLElement>(':focus-visible')
          const id = tile?.dataset.swatch
          attempt(STUDIO_PALETTES.find((palette) => palette.id === id)?.id ?? null)
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setFocused(null)
            settle()
          }
        }}
      >
        {STUDIO_PALETTES.map(({ id, mode: paletteMode }, index) => (
          <button
            key={id}
            type="button"
            data-swatch={id}
            data-mode={paletteMode}
            // The colors arrive as a wave from the corner the panel opens from.
            style={waveStyle(index)}
            aria-pressed={id === pin}
            aria-label={t('settings.appearance.studioTheme.swatch', '{{name}}, {{mode}}', {
              name: studioPaletteName(id, t),
              mode: modeNames[paletteMode]
            })}
            tabIndex={id === (focused ?? start) ? 0 : -1}
            // Move, not enter: a list scrolling under a resting pointer must not take over from the keyboard.
            onPointerMove={(event) => {
              if (event.pointerType !== 'touch') {
                attempt(id)
              }
            }}
            onFocus={(event) => {
              setFocused(id)
              if (event.currentTarget.matches(':focus-visible')) {
                attempt(id)
              }
            }}
            onClick={() => pickPalette(id, paletteMode)}
          >
            <i data-palette={id} aria-hidden>
              <b />
            </i>
            <span className="truncate">{studioPaletteName(id, t)}</span>
          </button>
        ))}
      </div>
      {pin || last ? (
        <button type="button" data-ts-return="" onClick={switchBack}>
          {pin || !last
            ? t('settings.appearance.studioTheme.useOriginal', 'Back to original')
            : t('settings.appearance.studioTheme.useLast', 'Back to {{name}}', {
                name: studioPaletteName(last, t)
              })}
        </button>
      ) : null}
      <div
        data-ts-modes=""
        role="group"
        aria-label={t('auto.components.settings.AppearancePane.932ff1fbff', 'Theme')}
      >
        {THEMES.map((theme) => {
          const color = theme === 'system' ? null : studioPin(choice, theme)
          return (
            <button
              key={theme}
              type="button"
              className="min-w-0"
              aria-pressed={theme === choice.theme}
              onClick={() => apply({ theme })}
            >
              {theme === 'system' ? null : <i data-palette={color ?? undefined} aria-hidden />}
              {modeNames[theme]}
              {theme === 'system' ? null : (
                <span className="min-w-0 truncate">
                  {color ? studioPaletteName(color, t) : original}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </section>
  )
}
