import { useLayoutEffect, useState, type RefObject } from 'react'
import { fitTreeTitle, type TreeTitleFit } from './tree-title-fit'

const FULL: TreeTitleFit = { cut: null, showTime: true }
const refits = new Map<Element, () => void>()
let sizes: ResizeObserver | null = null
let pen: CanvasRenderingContext2D | null = null

const refitAll = (): void => refits.forEach((refit) => refit())

function watchSize(element: Element, refit: () => void): () => void {
  if (typeof ResizeObserver !== 'function') {
    return () => {}
  }
  sizes ??= new ResizeObserver((entries) => {
    for (const entry of entries) {
      refits.get(entry.target)?.()
    }
  })
  if (refits.size === 0) {
    document.fonts?.addEventListener('loadingdone', refitAll)
  }
  refits.set(element, refit)
  sizes.observe(element)
  return () => {
    refits.delete(element)
    sizes?.unobserve(element)
    if (refits.size === 0) {
      document.fonts?.removeEventListener('loadingdone', refitAll)
    }
  }
}

function textWidth(text: string, element: Element): number {
  pen ??= document.createElement('canvas').getContext('2d')
  if (!pen) {
    return 0
  }
  const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(element)
  pen.font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily}`
  return pen.measureText(text).width
}

function outerWidth(element: HTMLElement | null): number {
  if (!element) {
    return 0
  }
  const { marginLeft, marginRight } = getComputedStyle(element)
  return element.offsetWidth + Number.parseFloat(marginLeft) + Number.parseFloat(marginRight)
}

/** Fits a tree row's title to its area. The area's width never depends on the result, so a fit cannot loop. */
export function useTreeTitleFit(
  refs: {
    area: RefObject<HTMLElement | null>
    title: RefObject<HTMLElement | null>
    kids: RefObject<HTMLElement | null>
    time: RefObject<HTMLElement | null>
  },
  text: { title: string; mark: string; time: string; kids: string; unread: boolean }
): TreeTitleFit {
  const [fit, setFit] = useState(FULL)
  const { area, title, kids, time } = refs
  useLayoutEffect(() => {
    const box = area.current
    const line = title.current
    if (!box || !line) {
      return
    }
    const refit = (): void => {
      if (!box.clientWidth) {
        return
      }
      const measure = (value: string): number => textWidth(value, line)
      const clock = time.current
      const next = fitTreeTitle(
        {
          width: box.clientWidth,
          title: text.title,
          beside: outerWidth(kids.current) + measure(text.mark),
          time: clock
            ? Math.ceil(textWidth(text.time, clock)) +
              Number.parseFloat(getComputedStyle(clock).paddingInlineStart)
            : 0,
          hasRate: Boolean(box.parentElement?.querySelector('[data-session-output-rate]'))
        },
        // A rounded-up pixel keeps the browser's own ellipsis from ever joining ours.
        (value) => Math.ceil(measure(value))
      )
      setFit((prev) => (prev.cut === next.cut && prev.showTime === next.showTime ? prev : next))
    }
    refit()
    return watchSize(box, refit)
  }, [area, title, kids, time, text.title, text.mark, text.time, text.kids, text.unread])
  return fit
}
