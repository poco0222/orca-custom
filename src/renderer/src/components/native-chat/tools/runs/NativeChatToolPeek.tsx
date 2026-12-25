import { useEffect, useRef, useState } from 'react'
import { flowIsStill } from '../flow/native-chat-flow-stillness'

/** Without the wave, long enough to read a line's start; faster output skips lines rather than flickering. */
const MIN_LINE_MS = 360

function useSteadyLine(text: string | null): string | null {
  const [line, setLine] = useState(text)
  const changedAt = useRef(Number.NEGATIVE_INFINITY)
  const still = text !== null && flowIsStill()
  useEffect(() => {
    if (text === line) {
      return
    }
    const wait = still ? changedAt.current + MIN_LINE_MS - performance.now() : 0
    const timer = setTimeout(
      () => {
        changedAt.current = performance.now()
        setLine(text)
      },
      Math.max(0, wait)
    )
    return () => clearTimeout(timer)
  }, [line, still, text])
  return still ? line : text
}

/** The one line a closed step shows beside its words; screen readers get those words, not this. */
export function NativeChatToolPeek({ text }: { text: string | null }): React.JSX.Element {
  const line = useSteadyLine(text)
  return (
    <span aria-hidden data-flow-tool="peek" data-native-chat-find-skip="">
      {line === null ? null : (
        <span data-flow-tool="peek-line" data-flow-words="side">
          {line}
        </span>
      )}
    </span>
  )
}
