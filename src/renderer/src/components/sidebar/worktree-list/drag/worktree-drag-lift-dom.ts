import { LIFTED_ATTR } from './worktree-drag-lift'

const SVG_REFERENCE_ATTRIBUTES = ['clip-path', 'mask', 'fill', 'stroke', 'filter', 'style', 'href']

/** Gives the copy its own SVG defs (an avatar's clip frame), so it never leans on the row the list may unmount. */
export function ownSvgDefinitions(source: HTMLElement, copy: HTMLElement, suffix: string): void {
  const sourceElements = [source, ...source.querySelectorAll('*')]
  const copyElements = [copy, ...copy.querySelectorAll('*')]
  const renamed = new Map<string, string>()
  sourceElements.forEach((element, index) => {
    const target = copyElements[index]
    if (
      element instanceof SVGElement &&
      element.id &&
      target &&
      !(element instanceof SVGSVGElement)
    ) {
      renamed.set(element.id, `${element.id}${suffix}`)
      target.id = `${element.id}${suffix}`
    }
  })
  if (renamed.size === 0) {
    return
  }
  for (const element of copy.querySelectorAll('svg, svg *')) {
    for (const name of SVG_REFERENCE_ATTRIBUTES) {
      const value = element.getAttribute(name)
      if (!value?.includes('#')) {
        continue
      }
      const next = value.replace(/#([^\s)"']+)/g, (match, id: string) =>
        renamed.has(id) ? `#${renamed.get(id)}` : match
      )
      if (next !== value) {
        element.setAttribute(name, next)
      }
    }
  }
}

export function copyLiftedAttributes(from: Element, to: Element): void {
  for (const name of to.getAttributeNames()) {
    if (name !== 'style' && !from.hasAttribute(name)) {
      to.removeAttribute(name)
    }
  }
  for (const { name, value } of Array.from(from.attributes)) {
    if (name !== 'style' && name !== LIFTED_ATTR && to.getAttribute(name) !== value) {
      to.setAttribute(name, value)
    }
  }
}

/**
 * Swallows the one click a drag's release (or a cancelled hold's) produces, then lets clicks through again.
 * A keyboard activation (detail 0) is never that click; a new press clears the window (pointer events).
 */
export function takeReleaseClick(
  until: { current: number },
  event: Pick<MouseEvent, 'detail'>
): boolean {
  if (event.detail === 0 || window.performance.now() >= until.current) {
    return false
  }
  until.current = 0
  return true
}
