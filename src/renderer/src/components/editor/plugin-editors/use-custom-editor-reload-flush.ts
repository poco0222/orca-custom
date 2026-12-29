import { useCallback, useEffect, useState } from 'react'
import type { PluginFrameEntryState } from '../../plugins/frames/use-plugin-frame-entry'

type ReadyEntry = Extract<PluginFrameEntryState, { status: 'ready' }>

export type CustomEditorReload = {
  /** The entry to render. */
  entry: PluginFrameEntryState
  /** The old frame is still mounted although a newer entry arrived. */
  waiting: boolean
  /** It answered no, or not in time; `flush` asks again and `release` gives its edits up. */
  refused: boolean
  flush: () => Promise<boolean>
  release: () => void
}

/**
 * On a reload (a new revision, or one that failed to load) the old document stays mounted until
 * `flush` reports its edits in the buffer. A frame that is gone cannot answer: call `release`.
 */
export function useCustomEditorReloadFlush(
  entry: PluginFrameEntryState,
  flush: () => Promise<boolean>
): CustomEditorReload {
  const [previous, setPrevious] = useState(entry)
  const [held, setHeld] = useState<{ entry: ReadyEntry; refused: boolean } | null>(null)
  if (previous !== entry) {
    setPrevious(entry)
    if (entry.status === 'loading' || entry.status === 'unresponsive') {
      // Another contribution, or a suspended frame: nothing here is worth waiting on.
      setHeld(null)
    } else if (
      held === null &&
      previous.status === 'ready' &&
      (entry.status === 'error' || entry.revision !== previous.revision)
    ) {
      setHeld({ entry: previous, refused: false })
    }
  }

  const flushFrame = useCallback(async () => {
    const flushed = await flush().catch(() => false)
    setHeld((current) => (current && !flushed ? { ...current, refused: true } : null))
    return flushed
  }, [flush])
  const release = useCallback(() => setHeld(null), [])

  const heldEntry = held?.entry ?? null
  useEffect(() => {
    if (heldEntry) {
      void flushFrame()
    }
  }, [heldEntry, flushFrame])

  const waiting = held !== null && (entry.status === 'ready' || entry.status === 'error')
  return {
    entry: waiting ? held.entry : entry,
    waiting,
    refused: waiting && held.refused,
    flush: flushFrame,
    release
  }
}
