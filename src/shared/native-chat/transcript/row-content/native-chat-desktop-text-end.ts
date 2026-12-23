import { isSpacelessScriptChar, pacedTextEnd } from './native-chat-text-reveal'

/** Text read on either side of a cut, so a long reply costs no more per step. */
const CLUSTER_REACH = 64
const MARK_REACH = 16
/** Opening brackets may stand between a mark and the character it needs. */
const MAX_CARRIED_UNITS = 4

/** Inline marks at the end of the drawn text: the renderer shows them raw until a character follows. */
const TRAILING_MARKS = /[*_~`][*_~`[("'“‘「『（《〈【［]*$/u

// The web client can run where Segmenter is missing; cuts then fall where they always have.
const graphemes =
  typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('und', { granularity: 'grapheme' })
    : undefined

function clusterEnd(text: string, end: number): number {
  if (!graphemes || end <= 0 || end >= text.length) {
    return end
  }
  const base = Math.max(0, end - CLUSTER_REACH)
  const cluster = graphemes.segment(text.slice(base, end + CLUSTER_REACH)).containing(end - base)
  const start = cluster ? base + cluster.index : end
  return cluster && start < end ? start + cluster.segment.length : end
}

/** Desktop cut: a spaceless character shows once the reveal enters it, received characters stay
 *  whole, and inline marks bring the received character after them. */
export function desktopNativeChatTextEnd(
  text: string,
  position: number,
  holdPartialWord: boolean,
  shown: number
): number {
  const from = Math.floor(position)
  const entered = position > from && from < text.length && isSpacelessScriptChar(text[from])
  const paced = entered ? from + 1 : pacedTextEnd(text, position, holdPartialWord)
  let end = clusterEnd(text, Math.max(shown, paced))
  for (
    let carried = 0;
    carried < MAX_CARRIED_UNITS &&
    end < text.length &&
    isSpacelessScriptChar(text[end]) &&
    TRAILING_MARKS.test(text.slice(Math.max(0, end - MARK_REACH), end));
    carried++
  ) {
    end = clusterEnd(text, end + 1)
  }
  return end
}
