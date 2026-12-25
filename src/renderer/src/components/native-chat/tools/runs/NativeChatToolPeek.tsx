import { useEffect, useRef, useState } from 'react'

/** Long enough to read a line's start; faster output skips lines rather than flickering. */
const MIN_LINE_MS = 360

/** The one line a closed step shows beside its words; screen readers get those words, not this. */
export function NativeChatToolPeek({ text }: { text: string | null }): React.JSX.Element {
  const [line, setLine] = useState<{ id: number; text: string | null; left: string | null }>({
    id: 0,
    text,
    left: null
  })
  const changedAt = useRef(Number.NEGATIVE_INFINITY)
  useEffect(() => {
    if (text === line.text) {
      return
    }
    const wait = text === null ? 0 : changedAt.current + MIN_LINE_MS - performance.now()
    const timer = setTimeout(
      () => {
        changedAt.current = performance.now()
        setLine((current) => ({ id: current.id + 1, text, left: current.text }))
      },
      Math.max(0, wait)
    )
    return () => clearTimeout(timer)
  }, [line.text, text])
  return (
    <span aria-hidden data-flow-tool="peek" data-native-chat-find-skip="">
      {line.left === null ? null : (
        <span key={line.id - 1} data-flow-tool="peek-line" data-leaves="">
          {line.left}
        </span>
      )}
      {line.text === null ? null : (
        <span key={line.id} data-flow-tool="peek-line" data-enters={line.id > 0 ? '' : undefined}>
          {line.text}
        </span>
      )}
    </span>
  )
}
