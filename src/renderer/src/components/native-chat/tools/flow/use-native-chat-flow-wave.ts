import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react'
import type { FlowPart } from './native-chat-flow-line'
import { NativeChatFlowWave } from './native-chat-flow-wave'

type Handover = { row: HTMLElement; wave: NativeChatFlowWave; quietAt: number | null }

/** Each transcript's status line: a tool's row that takes its place carries on from its words. */
const statusLines = new WeakMap<Element, Handover>()
/** One commit's effects; a row scrolled back into view later starts at rest. */
const SAME_MOMENT_MS = 50

const transcriptOf = (row: HTMLElement): Element =>
  row.closest('[data-native-chat-root]') ?? document.body

function wordsLeftTo(row: HTMLElement): readonly FlowPart[] | undefined {
  const line = statusLines.get(transcriptOf(row))
  if (!line || line.row === row) {
    return undefined
  }
  const justLeft =
    line.quietAt === null
      ? line.row.ariaHidden === 'true' || !line.row.isConnected
      : performance.now() - line.quietAt < SAME_MOMENT_MS
  return justLeft ? line.wave.said : undefined
}

/** Flows a working row's marked texts (`data-flow-words`) into their next ones; settled rows cost nothing.
 *  `said` stands for all that shows; `kind` for words that only count down, which change in place. */
export function useNativeChatFlowWave<Row extends HTMLElement>({
  live,
  said,
  kind,
  isStatus = false
}: {
  live: boolean
  said: string
  kind?: string
  isStatus?: boolean
}): {
  rowRef: RefObject<Row | null>
  layerRef: RefObject<HTMLSpanElement | null>
  onLightPass: () => void
} {
  const rowRef = useRef<Row | null>(null)
  const layerRef = useRef<HTMLSpanElement | null>(null)
  const held = useRef<{ wave: NativeChatFlowWave; row: Row; kind?: string } | null>(null)
  const wasQuiet = useRef(false)
  useLayoutEffect(() => {
    const row = rowRef.current
    const layer = layerRef.current
    const before = held.current
    if (!row || !layer || (!live && (!before || isStatus))) {
      if (before && isStatus && row) {
        statusLines.set(transcriptOf(row), { ...before, quietAt: performance.now() })
      }
      // Left running, it would clear the next wave's letters from the layer they share.
      before?.wave.dispose()
      wasQuiet.current = !live
      held.current = null
      return
    }
    if (before?.row === row) {
      held.current = { ...before, kind }
      if (kind !== undefined && kind === before.kind) {
        before.wave.rest()
      } else {
        before.wave.flow()
      }
      return
    }
    before?.wave.dispose()
    const wave = new NativeChatFlowWave(row, layer)
    held.current = { wave, row, kind }
    const from = isStatus ? (wasQuiet.current ? [] : undefined) : wordsLeftTo(row)
    if (from) {
      wave.flow(from)
    } else {
      wave.rest()
    }
    wave.sizeLight()
    if (isStatus) {
      statusLines.set(transcriptOf(row), { row, wave, quietAt: null })
    }
  }, [isStatus, kind, live, said])
  useLayoutEffect(
    () => () => {
      held.current?.wave.dispose()
      held.current = null
    },
    []
  )
  const onLightPass = useCallback(() => held.current?.wave.sizeLight(), [])
  return { rowRef, layerRef, onLightPass }
}
