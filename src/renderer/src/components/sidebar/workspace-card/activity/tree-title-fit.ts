export type TreeTitleFit = { cut: string | null; showTime: boolean }

/** Keep the head and the tail: similar tasks often differ only at the end. Null when nothing readable fits. */
export function cutMiddle(
  text: string,
  room: number,
  measure: (text: string) => number
): string | null {
  const chars = Array.from(text)
  for (let keep = chars.length - 1; keep > 2; keep--) {
    const tail = Math.max(2, Math.floor(keep * 0.45))
    const cut = `${chars
      .slice(0, keep - tail)
      .join('')
      .trimEnd()}…${chars.slice(-tail).join('').trimStart()}`
    if (measure(cut) <= room) {
      return cut
    }
  }
  return null
}

// A time beside less title than this says nothing about which session it belongs to.
const READABLE_CHARS = 5

/** The time leaves before the title gives up a character; as the row's only reading it stays while the title reads. */
export function fitTreeTitle(
  row: { width: number; title: string; beside: number; time: number; hasRate: boolean },
  measure: (text: string) => number
): TreeTitleFit {
  const full = measure(row.title)
  const alone = row.width - row.beside
  const withTime = alone - row.time
  if (row.time > 0 && full <= withTime) {
    return { cut: null, showTime: true }
  }
  if (row.time > 0 && !row.hasRate) {
    const cut = cutMiddle(row.title, withTime, measure)
    if (cut && Array.from(cut).length > READABLE_CHARS) {
      return { cut, showTime: true }
    }
  }
  return {
    cut: full <= alone ? null : (cutMiddle(row.title, alone, measure) ?? '…'),
    showTime: false
  }
}
