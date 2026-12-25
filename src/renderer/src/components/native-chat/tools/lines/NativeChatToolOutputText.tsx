import { useLayoutEffect, useRef } from 'react'
import { cn } from '@/lib/class-names'
import { drawFollowed, noteReaderScroll, toolOutputFollow } from './native-chat-tool-output-follow'
import { drawToolOutput, selectionTouches } from './native-chat-tool-output-text'

/** Output that grows keeps its own newest line in view until the reader scrolls up or selects in it. */
export function NativeChatToolOutputText({
  text,
  live,
  isError,
  followsEnd
}: {
  text: string
  live: boolean
  isError: boolean
  /** False once the reader asked for the whole output, which reads from where they are. */
  followsEnd: boolean
}): React.JSX.Element {
  const preRef = useRef<HTMLPreElement>(null)
  const drawn = useRef('')
  const follow = useRef(toolOutputFollow(live))
  useLayoutEffect(() => {
    const pre = preRef.current
    if (!pre || drawn.current === text) {
      return
    }
    drawFollowed(
      follow.current,
      pre,
      () => drawToolOutput(pre, drawn.current, text, live),
      () => followsEnd && !selectionTouches(pre)
    )
    drawn.current = text
  }, [followsEnd, live, text])
  return (
    <pre
      ref={preRef}
      data-native-chat-code-content
      onScroll={(event) => noteReaderScroll(follow.current, event.currentTarget)}
      className={cn(
        'max-h-55 overflow-auto whitespace-pre-wrap break-words font-mono text-chat-code scrollbar-sleek',
        isError ? 'text-destructive' : 'text-chat-foreground-faint'
      )}
    />
  )
}
