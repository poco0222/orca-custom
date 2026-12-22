import { basename } from '@/lib/path'
import { translate } from '@/i18n/i18n'

export function createMultiSelectDragGhost(paths: string[], rowW: number): HTMLDivElement {
  const MAX_SHOWN = 5

  // Detached drag images need the real row's glyph inlined.
  const FILE_ICON =
    '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2.5V3c0 2.828 0 4.243.879 5.121C14.757 9 16.172 9 19 9h.5m.5 1.657V14c0 3.771 0 5.657-1.172 6.828S15.771 22 12 22s-5.657 0-6.828-1.172S4 17.771 4 14V9.456c0-3.245 0-4.868.886-5.967a4 4 0 0 1 .603-.603C6.59 2 8.211 2 11.456 2c.705 0 1.058 0 1.381.114q.1.036.197.082c.31.148.559.397 1.058.896l4.736 4.736c.579.578.867.868 1.02 1.235c.152.368.152.776.152 1.594"/></svg>'

  const makeRow = (label: string, faded = false): HTMLDivElement => {
    const row = document.createElement('div')
    row.style.cssText = `display:flex;align-items:center;gap:4px;height:26px;padding:4px 8px;width:${rowW}px;box-sizing:border-box;font-size:12px;border-radius:2px;background:var(--accent);color:var(--accent-foreground);${faded ? 'opacity:0.6;' : ''}`
    const spacer = document.createElement('span')
    spacer.style.cssText = 'width:12px;height:12px;flex-shrink:0;'
    row.appendChild(spacer)
    const icon = document.createElement('span')
    icon.style.cssText =
      'width:12px;height:12px;flex-shrink:0;display:flex;align-items:center;color:var(--muted-foreground);'
    icon.innerHTML = FILE_ICON
    row.appendChild(icon)
    const name = document.createElement('span')
    name.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
    name.textContent = label
    row.appendChild(name)
    return row
  }

  const ghost = document.createElement('div')
  ghost.style.cssText =
    'position:fixed;top:-9999px;left:-9999px;pointer-events:none;display:flex;flex-direction:column;gap:1px;'

  for (const p of paths.slice(0, MAX_SHOWN)) {
    ghost.appendChild(makeRow(basename(p)))
  }
  if (paths.length > MAX_SHOWN) {
    ghost.appendChild(
      makeRow(
        translate(
          'auto.components.right.sidebar.fileExplorerMultiDrag.moreItems',
          '+{{count}} more',
          { count: paths.length - MAX_SHOWN, defaultValue_one: '+{{count}} more' }
        ),
        true
      )
    )
  }

  return ghost
}
