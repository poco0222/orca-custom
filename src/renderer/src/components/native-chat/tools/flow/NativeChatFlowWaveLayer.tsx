import type { RefObject } from 'react'

/** Where a working row's words are drawn while they change; its real text stays beneath, whole. */
export function NativeChatFlowWaveLayer({
  layerRef
}: {
  layerRef: RefObject<HTMLSpanElement | null>
}): React.JSX.Element {
  return (
    <span ref={layerRef} aria-hidden data-flow-wave-layer="" data-native-chat-find-skip="">
      <span data-flow-wave-group="words" />
      <span data-flow-wave-group="side" />
    </span>
  )
}
