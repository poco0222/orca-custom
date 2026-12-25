import { readMediaQuery } from '@/hooks/use-media-query'

const STILL = '(prefers-reduced-motion: reduce), (prefers-contrast: more), (forced-colors: active)'

/** Working rows change without moving when the system or Reduce Visual Effects asks for it. */
export function flowIsStill(): boolean {
  return readMediaQuery(STILL) || document.documentElement.hasAttribute('data-reduce-effects')
}
