export const NATIVE_CHAT_CLOSE_MS = 180
const MAX_CLOSING_STEPS = 60

/** Whether rows closing above the text outlast the chat's scrolling once `under` px below it are
 *  gone. There they pull the text up, so what is under it waits for them: closing together would
 *  drop the text past its place and back. */
export function nativeChatClosingEndsScrolling(
  view: HTMLElement,
  above: number,
  under: number
): boolean {
  return above > 0 && view.scrollHeight - under - view.clientHeight < above
}

/** Closes `total` pixels by whole pixels, easing out: scrolling lands on whole pixels, so a
 *  fraction would shake the text it holds still. */
export function animateNativeChatClosing(
  element: HTMLElement,
  total: number,
  at: (left: number) => Keyframe,
  options: KeyframeAnimationOptions
): Animation {
  const step = Math.max(1, Math.ceil(total / MAX_CLOSING_STEPS))
  const closed: number[] = []
  for (let px = 0; px < total; px += step) {
    closed.push(px / total)
  }
  closed.push(1)
  return element.animate(
    closed.map((part) => ({
      ...at(1 - part),
      offset: 1 - Math.cbrt(1 - part),
      easing: 'step-end'
    })),
    { duration: NATIVE_CHAT_CLOSE_MS, ...options }
  )
}
