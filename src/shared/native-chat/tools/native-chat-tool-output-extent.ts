import type { NativeChatToolResultBlock } from '../native-chat-types'

// Beside the blocks, not in them: a block is also what the journal stores, and this is only how one
// view of a row reads. A copy, or a block from anywhere else, answers false.
const wholeOutputs = new WeakSet<NativeChatToolResultBlock>()

/** Records that `block` was drawn from output nothing cut, so its last line is the newest one. */
export function markWholeToolOutput(block: NativeChatToolResultBlock): void {
  wholeOutputs.add(block)
}

export function holdsWholeToolOutput(block: NativeChatToolResultBlock): boolean {
  return wholeOutputs.has(block)
}
