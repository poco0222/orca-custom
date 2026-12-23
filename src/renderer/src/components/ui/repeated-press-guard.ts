const DOUBLE_PRESS_MS = 400
const SAME_SPOT_PX = 4
const REST_OF_PRESS = ['mousedown', 'pointerup', 'mouseup', 'click', 'dblclick'] as const

/**
 * Dispatched events carry no real position, so only the user's own mouse counts. Ctrl+click is a
 * right click on a Mac.
 */
function isPrimaryMousePress(event: PointerEvent): boolean {
  return event.isTrusted && event.pointerType === 'mouse' && event.button === 0 && !event.ctrlKey
}

/** Enter, Space and element.click() also arrive as clicks, but with no click count. */
function isFromPrimaryButton(event: MouseEvent): boolean {
  return event.isTrusted && event.button === 0 && (event.type !== 'click' || event.detail > 0)
}

function swallowPress(view: Window, press: PointerEvent): void {
  const done = new AbortController()
  const { signal } = done
  const end = (): void => done.abort()
  press.stopImmediatePropagation()
  for (const type of REST_OF_PRESS) {
    view.addEventListener(
      type,
      (event) => {
        if (!isFromPrimaryButton(event)) {
          return
        }
        event.preventDefault()
        event.stopImmediatePropagation()
        if (type === 'pointerup' || type === 'mouseup') {
          // The click and double click follow the release within the same task.
          view.setTimeout(end)
        }
      },
      { capture: true, signal }
    )
  }
  // The release may never arrive.
  view.addEventListener('pointerdown', end, { capture: true, signal })
  view.addEventListener('pointercancel', end, { capture: true, signal })
  // Not captured, or any element losing focus would count as the window losing it.
  view.addEventListener('blur', end, { signal })
}

/**
 * When a press closes its surface, the second press of a double click would land on whatever was
 * below. Presses are judged by spot and time alone; keys, focus, and any other press go through.
 * The returned cleanup counts as a close, so call it only when the surface goes away.
 */
export function guardRepeatedPress(surface: HTMLElement): () => void {
  const watching = new AbortController()
  const options = { capture: true, signal: watching.signal }
  let closingPress: PointerEvent | null = null
  surface.addEventListener(
    'pointerdown',
    (event) => {
      closingPress = isPrimaryMousePress(event) ? event : null
    },
    options
  )
  surface.addEventListener('keydown', () => (closingPress = null), options)

  const onClose = (): void => {
    const first = closingPress
    const view = surface.ownerDocument.defaultView
    closingPress = null
    if (!first || !view || performance.now() - first.timeStamp > DOUBLE_PRESS_MS) {
      return
    }
    const guard = new AbortController()
    view.addEventListener(
      'pointerdown',
      (next) => {
        if (
          isPrimaryMousePress(next) &&
          next.timeStamp - first.timeStamp <= DOUBLE_PRESS_MS &&
          Math.hypot(next.clientX - first.clientX, next.clientY - first.clientY) <= SAME_SPOT_PX
        ) {
          swallowPress(view, next)
        } else {
          guard.abort()
        }
      },
      { capture: true, signal: guard.signal }
    )
    // Only cleanup: a press delivered late is still judged by its own time above.
    view.setTimeout(() => guard.abort(), DOUBLE_PRESS_MS)
  }

  const observer = new MutationObserver(() => {
    if (surface.dataset.state === 'closed') {
      onClose()
    }
  })
  observer.observe(surface, { attributes: true, attributeFilter: ['data-state'] })
  return () => {
    observer.disconnect()
    watching.abort()
    onClose()
  }
}
