import { returnToCurrent } from './glass-tree-return'
import type { GlassContext } from './glass-tree-selection'

// One keyboard path through the whole glass tree, after the V10 draft: ArrowUp/ArrowDown/Home/End move across
// projects, workspaces, sessions and sub-agents; ArrowLeft folds an open level or goes to its parent; ArrowRight
// unfolds a folded level, goes to its first child, or, on the level holding the selection's marker, opens the
// path back to the current session. Enter and Space keep each item's own press.

const HEADER = "[data-worktree-sticky-header] [aria-expanded][tabindex='0']"
const WORKSPACE = "[data-worktree-card-surface] [data-worktree-title-inline-rename][tabindex='0']"
const ROW = "[data-workspace-agent-row][tabindex='0']"
const IDLE = '[data-idle-child-agent-group]'
const ITEM = `${HEADER}, ${WORKSPACE}, ${ROW}, ${IDLE}`

const MOVES = new Set(['ArrowDown', 'ArrowUp', 'Home', 'End'])

function contentOf(el: Element): HTMLElement | null {
  return el.closest<HTMLElement>('[data-worktree-sidebar-content]')
}

/** Every reachable item in tree order (folded, inert and frozen content excluded). */
export function treeItems(content: Element): HTMLElement[] {
  return Array.from(content.querySelectorAll<HTMLElement>(ITEM)).filter(
    (el) => !el.closest('[inert], [data-glass-tree-layer]') && el.getClientRects().length > 0
  )
}

function itemOf(el: Element): HTMLElement | null {
  return el instanceof HTMLElement && el.matches(ITEM) ? el : el.closest<HTMLElement>(ITEM)
}

function focusItem(el: HTMLElement | undefined): void {
  if (!el) {
    return
  }
  el.focus({ preventScroll: true })
  el.scrollIntoView({ block: 'nearest' })
}

/** Move focus along the whole tree. Returns false when the key is not a move or nothing could take focus. */
export function moveTreeFocus(from: Element, key: string): boolean {
  const content = contentOf(from)
  const item = itemOf(from)
  if (!content || !item || !MOVES.has(key)) {
    return false
  }
  if (key === 'Home' || key === 'End') {
    focusEdge(content, key === 'Home')
    return true
  }
  const items = treeItems(content)
  const next = items[items.indexOf(item) + (key === 'ArrowDown' ? 1 : -1)]
  focusItem(next)
  return Boolean(next)
}

/** Home/End reach the tree's logical first and last item, not the virtual list's mounted ones: scroll to the edge
 *  until the list stops growing there, then focus. */
function focusEdge(content: HTMLElement, first: boolean): void {
  const scroller = content.closest<HTMLElement>('[data-worktree-sidebar]')
  const settle = (tries: number): void => {
    const atEdge =
      !scroller ||
      (first
        ? scroller.scrollTop <= 0
        : scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1)
    if (!atEdge && tries < 12) {
      scroller.scrollTop = first ? 0 : scroller.scrollHeight
      requestAnimationFrame(() => settle(tries + 1))
      return
    }
    const items = treeItems(content)
    focusItem(first ? items[0] : items.at(-1))
  }
  settle(0)
}

function kindOf(item: HTMLElement): 'project' | 'workspace' | 'row' {
  return item.matches(ROW) ? 'row' : item.matches(WORKSPACE) ? 'workspace' : 'project'
}

export function workspaceToggle(item: HTMLElement): HTMLElement | null {
  return (
    item
      .closest('[data-worktree-card-surface]')
      ?.querySelector<HTMLElement>('[data-worktree-agent-mark-stack][aria-expanded]') ?? null
  )
}

/** The item one level up: a session's workspace, a workspace's project header. */
export function parentItem(item: HTMLElement): HTMLElement | undefined {
  const content = contentOf(item)
  if (!content) {
    return undefined
  }
  const items = treeItems(content)
  const index = items.indexOf(item)
  const kind = kindOf(item)
  for (let i = index - 1; i >= 0; i--) {
    const k = kindOf(items[i])
    if ((kind === 'row' && k === 'workspace') || (kind !== 'project' && k === 'project')) {
      return items[i]
    }
  }
  return undefined
}

/** Left and right on a project header or a workspace title. Returns true when it handled the key. */
function foldKeys(item: HTMLElement, key: string, context: () => GlassContext): boolean {
  const right = key === 'ArrowRight'
  const kind = kindOf(item)
  const toggle = kind === 'project' ? item : workspaceToggle(item)
  const open = toggle?.getAttribute('aria-expanded') === 'true'
  const holder = kind === 'project' ? item : item.closest('[data-worktree-card-hover-trigger]')
  if (right && holder?.hasAttribute('data-glass-holds-arc')) {
    const content = contentOf(item)
    if (content) {
      returnToCurrent(content, context)
      return true
    }
  }
  if (toggle && right !== open) {
    toggle.click()
    // Folding hands focus back to the level itself (a click on the chevron may have taken it).
    item.focus({ preventScroll: true })
    return true
  }
  if (right) {
    return moveTreeFocus(item, 'ArrowDown')
  }
  focusItem(parentItem(item))
  return true
}

/** The tree's own key handling for headers and workspace titles (rows route their keys through navigateAgent). */
export function onTreeKeyDown(event: KeyboardEvent, context: () => GlassContext): void {
  if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || event.defaultPrevented) {
    return
  }
  const target = event.target instanceof HTMLElement ? event.target : null
  if (target?.matches(IDLE)) {
    idleKeys(target, event)
    return
  }
  if (!target || !target.matches(`${HEADER}, ${WORKSPACE}`)) {
    return
  }
  if (target.matches(WORKSPACE) && target.isContentEditable) {
    return
  }
  // Enter and Space on a workspace title do what a click on it does: fold or unfold its sessions.
  if (target.matches(WORKSPACE) && (event.key === 'Enter' || event.key === ' ')) {
    const toggle = workspaceToggle(target)
    if (toggle) {
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) {
        toggle.click()
        target.focus({ preventScroll: true })
      }
    }
    return
  }
  const handled =
    event.key === 'ArrowLeft' || event.key === 'ArrowRight'
      ? foldKeys(target, event.key, context)
      : moveTreeFocus(target, event.key)
  if (handled) {
    event.preventDefault()
    event.stopPropagation()
  }
}

/** The level a closing branch belongs to: the session row it hangs under, or its workspace title. */
export function foldOwner(grid: Element): HTMLElement | null {
  const own = grid.parentElement?.querySelector<HTMLElement>(
    ':scope > [data-workspace-agent-row], :scope > * > [data-workspace-agent-row]'
  )
  if (own && !grid.contains(own)) {
    return own
  }
  return grid.closest('[data-worktree-card-surface]')?.querySelector<HTMLElement>(WORKSPACE) ?? null
}

/** The idle group among sub-agents: up/down along the tree, → opens it (then steps in), ← closes it or climbs. */
function idleKeys(group: HTMLElement, event: KeyboardEvent): void {
  const open = group.getAttribute('aria-expanded') === 'true'
  if (MOVES.has(event.key)) {
    moveTreeFocus(group, event.key)
  } else if (event.key === 'ArrowRight') {
    if (open) {
      moveTreeFocus(group, 'ArrowDown')
    } else {
      group.click()
    }
  } else if (event.key === 'ArrowLeft') {
    if (open) {
      group.click()
    } else {
      const grid = group.closest('.compact-agent-expansion-grid')
      if (grid) {
        foldOwner(grid)?.focus({ preventScroll: true })
      }
    }
  } else {
    return
  }
  event.preventDefault()
  event.stopPropagation()
}
