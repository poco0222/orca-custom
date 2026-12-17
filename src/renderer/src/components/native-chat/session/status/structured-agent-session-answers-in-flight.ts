/** Async question rows each open chat view holds answered by the person's answer still on its way
 *  to the agent. The host waits until delivery; status rows read this so they stop asking sooner. */
const ownersByPane = new Map<string, Map<object, readonly string[]>>()
const rowsByPane = new Map<string, ReadonlySet<string>>()
const listeners = new Set<(paneKey: string) => void>()

function sameRows(a: readonly string[] | undefined, b: readonly string[]): boolean {
  return a !== undefined && a.length === b.length && a.every((row, index) => row === b[index])
}

function publish(paneKey: string, owner: object, rows: readonly string[]): void {
  const owners = ownersByPane.get(paneKey)
  if (rows.length === 0 ? !owners?.has(owner) : sameRows(owners?.get(owner), rows)) {
    return
  }
  const next = new Map(owners)
  if (rows.length === 0) {
    next.delete(owner)
  } else {
    next.set(owner, rows)
  }
  if (next.size === 0) {
    ownersByPane.delete(paneKey)
    rowsByPane.delete(paneKey)
  } else {
    ownersByPane.set(paneKey, next)
    rowsByPane.set(paneKey, new Set([...next.values()].flat()))
  }
  for (const listener of listeners) {
    listener(paneKey)
  }
}

export const asyncAnswersInFlight = {
  publish,
  /** Stable until the pane's rows change, so a projection can compare it by identity. */
  read: (paneKey: string): ReadonlySet<string> | undefined => rowsByPane.get(paneKey),
  subscribe(listener: (paneKey: string) => void): () => void {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }
}
