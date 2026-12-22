import type React from 'react'
import type { WorktreePointerDrag } from './row-state'
import {
  LIFTED_ATTR,
  gridPx,
  liftedWorktreeRowHeight,
  releaseWorktreePointerDragLift,
  rootGrid
} from './worktree-drag-lift'
import {
  cloneSidebarDragSource,
  createSidebarDragPreview,
  setSidebarPointerDragDocumentStyles,
  updateSidebarDragPreviewPosition
} from './worktree-sidebar-pointer-drag-dom'
import { copyLiftedAttributes, ownSvgDefinitions } from './worktree-drag-lift-dom'

/** The floating copy every glass-tree lift shares: the list's scopes, the surface under its glass, and the row itself. */
export function createGlassLiftShell(args: {
  sourceRow: HTMLElement
  kind: 'workspace' | 'project'
  pointerX: number
  pointerY: number
}): {
  preview: HTMLElement
  layer: HTMLElement
  surface: HTMLElement
  clone: HTMLElement
  offsetX: number
  offsetY: number
  height: number
} {
  const { sourceRow } = args
  const rect = sourceRow.getBoundingClientRect()
  const offsetX = Math.min(Math.max(args.pointerX - rect.left, 0), rect.width)
  const offsetY = Math.min(Math.max(args.pointerY - rect.top, 0), rect.height)
  const preview = document.createElement('div')
  preview.setAttribute('data-worktree-sidebar-drag-preview', 'true')
  preview.setAttribute('data-worktree-sidebar-drag-preview-kind', args.kind)
  // The list's scopes, so rules keyed on the column and the glass tree draw the copy as they draw the row.
  preview.setAttribute('data-app-left-column', '')
  preview.setAttribute('data-glass-tree', '')
  preview.setAttribute('aria-hidden', 'true')
  // The column's scope may paint its backing; the copy carries none.
  preview.style.setProperty('background', 'transparent', 'important')
  const inherited = getComputedStyle(sourceRow)
  Object.assign(preview.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: `${rect.width}px`,
    pointerEvents: 'none',
    transformOrigin: 'top left',
    color: inherited.color,
    fontFamily: inherited.fontFamily,
    fontSize: inherited.fontSize,
    lineHeight: inherited.lineHeight,
    letterSpacing: inherited.letterSpacing
  })

  const layer = document.createElement('div')
  layer.setAttribute('data-worktree-drag-lift-layer', '')
  const surface = document.createElement('div')
  surface.setAttribute('data-worktree-drag-lift-surface', '')
  layer.append(surface)

  const body = document.createElement('div')
  body.setAttribute('data-worktree-drag-lift-body', '')
  const clone = cloneSidebarDragSource(sourceRow)
  clone.style.removeProperty('opacity')
  clone.style.removeProperty('transition')
  ownSvgDefinitions(sourceRow, clone, '-lift')
  body.appendChild(clone)
  preview.append(layer, body)
  return { preview, layer, surface, clone, offsetX, offsetY, height: rect.height }
}

/**
 * A pointer-following copy of a glass-tree card: its row as drawn, and the tree layer's glass for it (group glass,
 * selection glass, marker arc) mirrored every frame from the live layer, which hides its own pieces meanwhile.
 * No scale and no backing beyond the sidebar surface in the glass's own shape, with a soft shadow.
 */
export function createWorktreeGlassLiftPreview(args: {
  sourceRow: HTMLElement
  worktreeKey: string
  pointerX: number
  pointerY: number
  draggedCount: number
}): { preview: HTMLElement; offsetX: number; offsetY: number; height: number } {
  const { sourceRow } = args
  const { preview, layer, surface, clone, offsetX, offsetY } = createGlassLiftShell({
    ...args,
    kind: 'workspace'
  })
  const groups = document.createElement('div')
  const selection = document.createElement('div')
  layer.append(groups, selection)

  if (args.draggedCount > 1) {
    const badge = document.createElement('span')
    badge.setAttribute('data-worktree-sidebar-drag-count', 'true')
    badge.textContent = String(args.draggedCount)
    preview.appendChild(badge)
  }

  const sourceGrid = rootGrid(sourceRow)
  const cloneGrid = rootGrid(clone)
  const FADING = ':is([data-workspace-agent-row], [data-idle-child-agent-group])'
  const sourceFading = sourceGrid
    ? Array.from(sourceGrid.querySelectorAll<HTMLElement>(FADING))
    : []
  const cloneFading = cloneGrid ? Array.from(cloneGrid.querySelectorAll<HTMLElement>(FADING)) : []
  // The fold and its rows' fade run on the live row; the copy follows them instead of snapping.
  const syncGrid = (): void => {
    if (sourceGrid?.isConnected && cloneGrid) {
      cloneGrid.style.transition = 'none'
      cloneGrid.style.gridTemplateRows = `${gridPx(sourceGrid)}px`
      sourceFading.forEach((row, index) => {
        const copy = cloneFading[index]
        if (copy) {
          copy.style.transition = 'none'
          copy.style.opacity = getComputedStyle(row).opacity
        }
      })
    }
  }
  syncGrid()

  const content = sourceRow.closest('[data-worktree-sidebar-content]')
  const treeLayer = content?.querySelector(':scope > [data-glass-tree-layer]') ?? null
  const identities = new Set(
    [sourceRow, ...sourceRow.querySelectorAll<HTMLElement>('[data-worktree-host-identity]')]
      .map((element) => element.dataset.worktreeHostIdentity)
      .filter((key): key is string => Boolean(key))
  )
  const mirrors = new Map<HTMLElement, HTMLElement>()
  const lifted = new Set<HTMLElement>()

  const mirror = (orig: HTMLElement, parent: HTMLElement, source: DOMRect): HTMLElement => {
    let copy = mirrors.get(orig)
    if (!copy) {
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: cloneNode preserves the HTMLElement type.
      copy = orig.cloneNode(true) as HTMLElement
      mirrors.set(orig, copy)
      parent.appendChild(copy)
    }
    const r = orig.getBoundingClientRect()
    copyLiftedAttributes(orig, copy)
    copy.style.cssText = orig.style.cssText
    copy.style.transform = `translate(${(r.left - source.left).toFixed(2)}px, ${(r.top - source.top).toFixed(2)}px)`
    Array.from(orig.children).forEach((child, index) => {
      const target = copy.children[index]
      if (child instanceof HTMLElement && target instanceof HTMLElement) {
        target.style.cssText = child.style.cssText
      }
    })
    copy.hidden = false
    return copy
  }

  // The tree sizes a group's glass after layout; this frame's height comes from the copy's own card instead.
  const fitGroupToCopy = (copy: HTMLElement, key: string): void => {
    const owner = [
      clone,
      ...clone.querySelectorAll<HTMLElement>('[data-worktree-host-identity]')
    ].find((element) => element.dataset.worktreeHostIdentity === key)
    const card = owner?.querySelector('[data-worktree-card-surface]')
    if (!card) {
      return
    }
    const cardRect = card.getBoundingClientRect()
    const cloneRect = clone.getBoundingClientRect()
    const x = copy.style.transform.match(/translate\(([-\d.]+)px/)?.[1] ?? '0'
    copy.style.transform = `translate(${x}px, ${(cardRect.top - cloneRect.top).toFixed(2)}px)`
    copy.style.height = `${cardRect.height.toFixed(2)}px`
  }

  const syncGlass = (): void => {
    if (!treeLayer || !sourceRow.isConnected) {
      return
    }
    const source = sourceRow.getBoundingClientRect()
    const live = new Set<HTMLElement>()
    let lead: HTMLElement | null = null
    for (const glass of treeLayer.querySelectorAll<HTMLElement>('[data-glass-group]')) {
      if (identities.has(glass.dataset.key ?? '')) {
        live.add(glass)
        const copy = mirror(glass, groups, source)
        fitGroupToCopy(copy, glass.dataset.key ?? '')
        if (glass.dataset.key === args.worktreeKey) {
          lead = copy
        }
      }
    }
    for (const piece of treeLayer.querySelectorAll<HTMLElement>(
      ':scope > :is([data-glass-select], [data-glass-marker])'
    )) {
      const r = piece.getBoundingClientRect()
      const middle = r.top + r.height / 2
      if (piece.dataset.mode !== 'none' && middle >= source.top && middle <= source.bottom) {
        live.add(piece)
        mirror(piece, selection, source)
      }
    }
    for (const [orig, copy] of mirrors) {
      if (!live.has(orig)) {
        copy.hidden = true
      }
    }
    for (const orig of lifted) {
      if (!live.has(orig)) {
        orig.removeAttribute(LIFTED_ATTR)
        lifted.delete(orig)
      }
    }
    for (const orig of live) {
      if (!lifted.has(orig)) {
        orig.setAttribute(LIFTED_ATTR, '')
        lifted.add(orig)
      }
    }
    surface.hidden = lead === null
    if (lead) {
      surface.style.transform = lead.style.transform
      surface.style.width = lead.style.width
      surface.style.height = lead.style.height
    }
  }

  const frame = (): void => {
    if (!preview.isConnected) {
      for (const orig of lifted) {
        orig.removeAttribute(LIFTED_ATTR)
      }
      lifted.clear()
      return
    }
    syncGrid()
    syncGlass()
    window.requestAnimationFrame(frame)
  }

  updateSidebarDragPreviewPosition({
    preview,
    pointerX: args.pointerX,
    pointerY: args.pointerY,
    offsetX,
    offsetY
  })
  document.body.appendChild(preview)
  syncGlass()
  window.requestAnimationFrame(frame)
  return { preview, offsetX, offsetY, height: liftedWorktreeRowHeight(sourceRow) }
}

/** Lifts the pressed row into its pointer-following copy and hides the row in the same frame. */
export function liftWorktreeDragSource(drag: {
  sourceRow: HTMLElement
  worktreeKey: string
  currentX: number
  currentY: number
  draggedIds: readonly string[]
}): { preview: HTMLElement; offsetX: number; offsetY: number; height: number } {
  const args = {
    sourceRow: drag.sourceRow,
    pointerX: drag.currentX,
    pointerY: drag.currentY,
    draggedCount: drag.draggedIds.length
  }
  const shown = drag.sourceRow.closest('[data-glass-tree]')
    ? createWorktreeGlassLiftPreview({ ...args, worktreeKey: drag.worktreeKey })
    : createSidebarDragPreview(args)
  // Not through the row's opacity fade: the source and its copy must never show together.
  drag.sourceRow.style.transition = 'none'
  drag.sourceRow.style.opacity = '0'
  return shown
}

/** Unmounting mid-press or mid-drag must not leave a card folded, a row hidden or a copy floating. */
export function dropWorktreePointerDragOnUnmount(
  ref: React.RefObject<WorktreePointerDrag | null>
): void {
  const drag = ref.current
  if (!drag) {
    return
  }
  releaseWorktreePointerDragLift(drag, false)
  drag.preview?.remove()
  ref.current = null
  setSidebarPointerDragDocumentStyles(false)
}
