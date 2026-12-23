import { Pin, X } from 'lucide-react'

// Why the close button's own focus, not the tab's: focusing a pinned tab must not hide its pin.
const SHOW_CLOSE =
  'opacity-0 group-hover:opacity-100 group-has-[[data-tab-close-button]:focus-visible]:opacity-100'
const HIDE_PIN = 'group-hover:opacity-0 group-has-[[data-tab-close-button]:focus-visible]:opacity-0'
// Both share one cell, so the swap crossfades in place.
const GLYPH =
  'col-start-1 row-start-1 w-3 h-3 transition-opacity duration-60 ease-out group-hover:duration-100 group-has-[[data-tab-close-button]:focus-visible]:duration-0 motion-reduce:transition-none reduce-effects:transition-none'

/** A pinned tab's close button shows a pin at rest and × on tab hover or its own keyboard focus. */
export function TabCloseGlyph({ isPinned }: { isPinned: boolean }): React.JSX.Element {
  if (!isPinned) {
    return <X className="w-3 h-3" />
  }
  return (
    <span className="grid">
      <Pin className={`${GLYPH} ${HIDE_PIN}`} />
      <X className={`${GLYPH} ${SHOW_CLOSE}`} />
    </span>
  )
}
