import type { NativeChatMessage } from '../../native-chat-types'
import { createPendingAskScanner, type PendingAskScan } from '../native-chat-ask'
import { isPendingNativeChatUserMessage } from './native-chat-ask-answer'
import { nativeChatAskScanOrder } from './native-chat-ask-order'

/** `scanPendingAsks`, also naming the question rows it closed for an answer whose delivery is
 *  still pending: the card stops asking them, while the host's status waits until delivery. */
export function scanPendingAsksWithAnsweredRows(
  messages: readonly NativeChatMessage[]
): PendingAskScan & { answeredPendingRows: readonly string[] } {
  const scanner = createPendingAskScanner()
  const answeredPendingRows: string[] = []
  for (const message of nativeChatAskScanOrder(messages)) {
    const before = isPendingNativeChatUserMessage(message)
      ? [...scanner.current().contributors]
      : null
    scanner.append(message)
    if (before) {
      const open = scanner.current().contributors
      for (const contributor of before) {
        if (!open.includes(contributor)) {
          answeredPendingRows.push(contributor.sourceRowId)
        }
      }
    }
  }
  return { ...scanner.current(), answeredPendingRows }
}
