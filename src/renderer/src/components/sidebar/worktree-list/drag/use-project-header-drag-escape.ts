import { useEffect } from 'react'
import { addAppKeyListener, removeAppKeyListener } from '@/lib/keyboard/app-keyboard-router'

/** Esc during a lifted project drag only cancels the drag, as in a workspace drag. */
export function useProjectHeaderDragEscape(
  armed: boolean,
  isLifted: () => boolean,
  cancel: () => void
): void {
  useEffect(() => {
    if (!armed) {
      return
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || !isLifted()) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      cancel()
    }
    addAppKeyListener('keydown', onKeyDown)
    return () => removeAppKeyListener('keydown', onKeyDown)
  }, [armed, cancel, isLifted])
}
