import { useSyncExternalStore } from 'react'

let active = false
const listeners = new Set<() => void>()
export function setGlassActive(next: boolean): void {
  if (active === next) {
    return
  }
  active = next
  listeners.forEach((notify) => notify())
}
function subscribe(notify: () => void): () => void {
  listeners.add(notify)
  return () => listeners.delete(notify)
}
const read = () => active
export function useGlassTheme(): boolean {
  return useSyncExternalStore(subscribe, read, read)
}
