/** Prevent the post-drag click from toggling the reordered section; time out if no click arrives. */
export function swallowNextClickOnDragHandle(handleEl: HTMLElement): ReturnType<typeof setTimeout> {
  const swallow = (event: MouseEvent): void => {
    const target = event.target as Node | null
    if (target && handleEl.contains(target)) {
      event.stopPropagation()
      event.preventDefault()
    }
    window.removeEventListener('click', swallow, true)
  }
  window.addEventListener('click', swallow, true)
  return setTimeout(() => window.removeEventListener('click', swallow, true), 0)
}

/** After a cancel with the button still down, the eventual release must not click the header; a new press ends the wait. */
export function swallowHeldPressClick(handleEl: HTMLElement): void {
  const stop = (): void => {
    window.removeEventListener('pointerup', onRelease, true)
    window.removeEventListener('pointerdown', stop, true)
    window.removeEventListener('pointercancel', stop, true)
  }
  const onRelease = (): void => {
    stop()
    swallowNextClickOnDragHandle(handleEl)
  }
  window.addEventListener('pointerup', onRelease, true)
  window.addEventListener('pointerdown', stop, true)
  window.addEventListener('pointercancel', stop, true)
}
