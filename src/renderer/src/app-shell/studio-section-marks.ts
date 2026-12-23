export const STREAMING_ATTRIBUTE = 'data-native-chat-streaming'
const answer = '[data-native-chat-message-author="agent"] .native-chat-markdown'
const totals = '[class~="group/chat-card"] > div > .tabular-nums'
export const studioSection = `${answer}, ${totals}`

/** Marks a reply's opening bold sentence, or a diff summary's added share, for the studio sheet. */
export function markSection(node: HTMLElement): void {
  if (node.matches(totals)) {
    const count = (kind: string): number =>
      Math.abs(Number(node.querySelector(`[style*="--git-decoration-${kind}"]`)?.textContent ?? 0))
    const added = count('added')
    const total = added + count('deleted')
    const valid = Number.isFinite(total) && total > 0
    if (valid) {
      node.style.setProperty('--oc-added', `${(100 * added) / total}%`)
    } else {
      node.style.removeProperty('--oc-added')
    }
    node.toggleAttribute('data-oc-ratio', valid)
    return
  }

  // Only promote an existing opening emphasis. Keep the transcript and its copy range intact.
  const lead = node.querySelector(':scope > p > strong')
  const previous = node.querySelector('[data-oc-lead]')
  if (previous !== lead) {
    previous?.removeAttribute('data-oc-lead')
  }
  if (lead) {
    const words = lead.textContent.trim()
    // Unclosed bold is drawn closed while text arrives, so "v1." may still become "v1.2".
    const settled =
      !node.hasAttribute(STREAMING_ATTRIBUTE) ||
      lead.nextSibling !== null ||
      Boolean(lead.parentElement?.nextElementSibling) ||
      lead.hasAttribute('data-oc-lead')
    lead.toggleAttribute(
      'data-oc-lead',
      settled &&
        !lead.parentElement?.previousElementSibling &&
        !lead.previousSibling &&
        words.length <= 30 &&
        /[。！？.!?]$/.test(words)
    )
  }
}
