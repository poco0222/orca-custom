import { useEffect, type PointerEvent } from 'react'
import { Mic, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'

type HeldPress = { pointerId: number; onEnd: () => void }

// Outside the button: words arriving can redraw the composer, and its mic with it, mid-press.
let heldPress: HeldPress | null = null
const enabledMics = new Set<{ onEnd: () => void }>()

/** Ends the press once, for the composer that `onEnd` belongs to. */
function endHeldPress(onEnd: () => void, pointerId?: number): void {
  if (
    heldPress?.onEnd === onEnd &&
    (pointerId === undefined || pointerId === heldPress.pointerId)
  ) {
    heldPress = null
    onEnd()
  }
}

/** One press of the main mouse button, a first finger or a pen tip. `onEnd` must be stable: it tells
 *  a composer's redrawn button from another composer's. */
function useHeldPress(enabled: boolean, onStart: () => void, onEnd: () => void) {
  useEffect(() => {
    if (!enabled) {
      endHeldPress(onEnd)
      return
    }
    const mic = { onEnd }
    const release = (event: globalThis.PointerEvent): void => endHeldPress(onEnd, event.pointerId)
    enabledMics.add(mic)
    window.addEventListener('pointerup', release, true)
    window.addEventListener('pointercancel', release, true)
    return () => {
      enabledMics.delete(mic)
      window.removeEventListener('pointerup', release, true)
      window.removeEventListener('pointercancel', release, true)
      // After this commit's effects, so a redrawn button can take the press over.
      queueMicrotask(() => {
        if (![...enabledMics].some((other) => other.onEnd === onEnd)) {
          endHeldPress(onEnd)
        }
      })
    }
  }, [enabled, onEnd])
  return {
    onPointerDown: (event: PointerEvent) => {
      // Control-click is the Mac's right click.
      const secondary = event.button !== 0 || (event.ctrlKey && navigator.userAgent.includes('Mac'))
      if (!enabled || !event.isPrimary || secondary) {
        return
      }
      event.preventDefault()
      if (heldPress) {
        // The same pointer pressing again means its release was never seen.
        if (heldPress.pointerId === event.pointerId) {
          endHeldPress(heldPress.onEnd)
        }
        return
      }
      heldPress = { pointerId: event.pointerId, onEnd }
      onStart()
    },
    // Letting go of the main button while another stays down sends no pointerup.
    onPointerMove: (event: PointerEvent) => {
      if ((event.buttons & 1) === 0) {
        endHeldPress(onEnd, event.pointerId)
      }
    },
    onPointerLeave: (event: PointerEvent) => endHeldPress(onEnd, event.pointerId),
    onLostPointerCapture: (event: PointerEvent) => endHeldPress(onEnd, event.pointerId)
  }
}

/** The composer's mic: a tap toggles dictation, or in hold mode it records while pressed. */
export function NativeChatDictationButton({
  disabled,
  isDictating,
  isHoldMode,
  onToggle,
  onHoldStart,
  onHoldEnd,
  compact = false
}: {
  disabled: boolean
  isDictating: boolean
  isHoldMode: boolean
  onToggle: () => void
  onHoldStart: () => void
  onHoldEnd: () => void
  /** Compact 24px button for inline fields such as Needs-you "Other…" rows. */
  compact?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const label = isDictating
    ? t('components.native-chat.composer.stopDictation', 'Stop dictation')
    : t('components.native-chat.composer.startDictation', 'Start dictation')
  const hold = useHeldPress(isHoldMode && !disabled, onHoldStart, onHoldEnd)
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant={isDictating ? 'secondary' : compact ? 'ghost-muted' : 'ghost'}
          size={compact ? 'icon-xs' : 'icon-sm'}
          aria-label={label}
          disabled={disabled}
          onClick={isHoldMode ? undefined : onToggle}
          {...hold}
          className={compact ? 'pointer-coarse:size-8' : 'pointer-coarse:size-11'}
        >
          {isDictating ? (
            <Square className={compact ? 'size-3 fill-current' : 'size-3.5 fill-current'} />
          ) : (
            <Mic className={compact ? 'size-3.5' : 'size-4'} />
          )}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
