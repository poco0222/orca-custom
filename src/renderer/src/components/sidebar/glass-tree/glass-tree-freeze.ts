// Frozen pictures for the glass tree's project fold: an attribute-free, inert copy of a row with its computed look
// inlined (pseudo-elements made real, SVG ids renamed), so the copy never answers a query, takes focus or a hit.

const SVG_NS = 'http://www.w3.org/2000/svg'
const SVG_DROP = /^(id|class|style|role|tabindex|title|aria-.*|data-.*)$/
const URL_REF = /url\(#([^)]+)\)/g

/** A styled, attribute-free copy of one element and its subtree, pseudo-elements made real. */
export function freeze(src: Element, suffix: string): HTMLElement {
  const copy = freezeNode(src, suffix)
  if (copy instanceof HTMLElement) {
    return copy
  }
  const wrap = document.createElement('span')
  wrap.append(copy)
  return wrap
}

// What a still picture of a row needs; copying every computed property costs ~5x more for nothing visible.
const PICTURE_PROPS = [
  'display',
  'position',
  'inset',
  'top',
  'right',
  'bottom',
  'left',
  'z-index',
  'box-sizing',
  'isolation',
  'width',
  'height',
  'min-width',
  'min-height',
  'max-width',
  'max-height',
  'margin',
  'padding',
  'border-width',
  'border-style',
  'border-color',
  'border-radius',
  'flex-direction',
  'flex-wrap',
  'flex-grow',
  'flex-shrink',
  'flex-basis',
  'order',
  'align-items',
  'align-self',
  'align-content',
  'justify-content',
  'justify-items',
  'justify-self',
  'gap',
  'grid-template-columns',
  'grid-template-rows',
  'grid-column',
  'grid-row',
  'grid-auto-flow',
  'overflow',
  'visibility',
  'opacity',
  'color',
  'background-color',
  'background-image',
  'background-size',
  'background-position',
  'background-repeat',
  'background-clip',
  'box-shadow',
  'outline',
  'outline-offset',
  'transform',
  'translate',
  'scale',
  'rotate',
  'transform-origin',
  'filter',
  'backdrop-filter',
  'mix-blend-mode',
  'clip-path',
  'mask-image',
  'mask-size',
  'mask-position',
  'mask-repeat',
  'mask-mode',
  '-webkit-mask-image',
  '-webkit-mask-size',
  '-webkit-mask-position',
  '-webkit-mask-repeat',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-variant-numeric',
  'font-feature-settings',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-overflow',
  'text-decoration',
  'text-transform',
  'white-space',
  'word-break',
  'overflow-wrap',
  'vertical-align',
  '-webkit-font-smoothing',
  'object-fit',
  'object-position',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin'
]

function styleText(cs: CSSStyleDeclaration): string {
  let text = ''
  for (const p of PICTURE_PROPS) {
    const v = cs.getPropertyValue(p)
    if (v) {
      text += `${p}:${v};`
    }
  }
  return `${text}transition:none;animation:none;pointer-events:none;`
}

function pseudo(src: Element, which: '::before' | '::after'): HTMLElement | null {
  const cs = getComputedStyle(src, which)
  const content = cs.content
  if (!content || content === 'none' || content === 'normal') {
    return null
  }
  const span = document.createElement('span')
  span.setAttribute('style', styleText(cs).replace(/(^|;)content:[^;]*;/, '$1'))
  const text = /^"(.*)"$/.exec(content)
  span.textContent = text ? text[1] : ''
  return span
}

function freezeNode(src: Node, suffix: string): Node {
  if (src.nodeType === Node.TEXT_NODE) {
    return document.createTextNode(src.textContent ?? '')
  }
  if (!(src instanceof Element)) {
    return document.createTextNode('')
  }
  if (src.namespaceURI === SVG_NS) {
    return freezeSvg(src, suffix, src.tagName.toLowerCase() === 'svg')
  }
  let dst: HTMLElement
  if (src instanceof HTMLImageElement) {
    const img = document.createElement('img')
    img.src = src.currentSrc || src.src
    img.alt = ''
    dst = img
  } else if (src instanceof HTMLCanvasElement) {
    const canvas = document.createElement('canvas')
    canvas.width = src.width
    canvas.height = src.height
    try {
      canvas.getContext('2d')?.drawImage(src, 0, 0)
    } catch {
      // A tainted or lost canvas simply stays blank in the picture.
    }
    dst = canvas
  } else {
    dst = document.createElement('span')
  }
  dst.setAttribute('style', styleText(getComputedStyle(src)))
  const before = pseudo(src, '::before')
  if (before) {
    dst.append(before)
  }
  if (!(src instanceof HTMLImageElement || src instanceof HTMLCanvasElement)) {
    for (const child of src.childNodes) {
      dst.append(freezeNode(child, suffix))
    }
  }
  const after = pseudo(src, '::after')
  if (after) {
    dst.append(after)
  }
  return dst
}

function freezeSvg(src: Element, suffix: string, root: boolean): Element {
  const dst = document.createElementNS(SVG_NS, src.tagName)
  for (const a of src.attributes) {
    if (a.name === 'id') {
      dst.setAttribute('id', a.value + suffix)
    } else if (!SVG_DROP.test(a.name)) {
      dst.setAttribute(
        a.name,
        a.value
          .replace(URL_REF, (_m, id: string) => `url(#${id}${suffix})`)
          .replace(/^#(.+)$/, (m, id: string) => (a.name.endsWith('href') ? `#${id}${suffix}` : m))
      )
    }
  }
  const cs = getComputedStyle(src)
  // The root carries its box and colour; inner shapes keep their own paint (fills may be gradients by url).
  dst.setAttribute(
    'style',
    root
      ? styleText(cs)
      : `fill:${cs.fill.replace(URL_REF, (_m, id: string) => `url(#${id}${suffix})`)};stroke:${cs.stroke.replace(URL_REF, (_m, id: string) => `url(#${id}${suffix})`)};opacity:${cs.opacity};transform:${cs.transform};transform-origin:${cs.transformOrigin};`
  )
  for (const child of src.childNodes) {
    dst.append(
      child instanceof Element
        ? freezeSvg(child, suffix, false)
        : document.createTextNode(child.textContent ?? '')
    )
  }
  return dst
}
