import React, { useLayoutEffect, useRef } from 'react'
import {
  useActiveWorktree,
  useActiveWorktreeId
} from '@/store/workspaces/selection/use-selected-worktree'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useFocusedAgentPaneKey } from '../workspace-card/activity/focused-agent-row-highlight'
import {
  createSelectionDriver,
  resolveHolder,
  type GlassContext,
  type SelectionDriver
} from './glass-tree-selection'
import { syncGroupGlass, syncHeaderActions } from './glass-tree-groups'
import { projectHeader } from './glass-tree-geometry'
import { returnToCurrent } from './glass-tree-return'
import { useOpenDispatchedBranches } from './open-dispatched-branches'
import { foldOwner, onTreeKeyDown } from './glass-tree-keyboard'
import './glass-tree.css'

const WATCHED = [
  'inert',
  'aria-expanded',
  'data-focused-agent-pane',
  'data-contains-focused-agent',
  'data-worktree-card-active',
  'data-worktree-card-selected',
  'data-worktree-lineage-drop-target',
  'data-worktree-card-menu-open',
  'class'
]
const FOLDING = new Set(['inert', 'aria-expanded', 'class'])

function useGlassContext(): GlassContext {
  const activeRepoId = useActiveWorktree()?.repoId ?? null
  const activeHostId = useAppStoreKey('activeWorkspaceExecutionHostId') ?? null
  // An empty id never matches the active workspace, so no workspace means no current session.
  const hasCurrent = useFocusedAgentPaneKey(useActiveWorktreeId() ?? '') !== null
  return { activeRepoId, activeHostId, hasCurrent }
}

/** The tree's layers inside the virtual list: group glass and selection glass under the rows, the parent marker
 *  and its return lane above them. One driver places them every frame while anything moves. */
export function GlassTreeLayer(): React.JSX.Element {
  useOpenDispatchedBranches()
  const t = useTranslate()
  const context = useGlassContext()
  const contextRef = useRef(context)
  // Kept current after each commit, before the layer's own effects and before any handler reads it.
  useLayoutEffect(() => {
    contextRef.current = context
  })
  const rootRef = useRef<HTMLDivElement>(null)
  const groupsRef = useRef<HTMLDivElement>(null)
  const glassRef = useRef<HTMLDivElement>(null)
  const arcRef = useRef<HTMLDivElement>(null)
  const arcInnerRef = useRef<HTMLSpanElement>(null)
  const glassInnerRef = useRef<HTMLSpanElement>(null)
  const hitRef = useRef<HTMLButtonElement>(null)
  const kickRef = useRef<(fold?: boolean) => void>(() => {})

  useLayoutEffect(() => {
    const root = rootRef.current
    const content = root?.parentElement
    const scroller = content?.closest<HTMLElement>('[data-worktree-sidebar]')
    const glass = glassRef.current
    const glassInner = glassInnerRef.current
    if (!root || !content || !glass || !glassInner || !arcRef.current || !arcInnerRef.current) {
      return
    }
    const driver: SelectionDriver = createSelectionDriver(
      content,
      { glass, glassInner, arc: arcRef.current, arcInner: arcInnerRef.current },
      () => contextRef.current
    )
    let raf = 0
    let hovered: Element | null = null
    const step = (): void => {
      raf = 0
      const moving = driver.frame(performance.now())
      const holder = driver.holder()
      syncGroupGlass(content, groupsRef.current, hovered, holder)
      syncHeaderActions(content)
      placeReturnLane(content, hitRef.current, holder)
      if (moving) {
        raf = requestAnimationFrame(step)
      }
    }
    const kick = (fold = false): void => {
      if (fold) {
        driver.noteFold(performance.now())
      }
      if (!raf) {
        raf = requestAnimationFrame(step)
      }
    }
    kickRef.current = kick
    // A branch folded under focus (a mouse fold) hands focus to its own level instead of dropping it to the page.
    let lastFocus: Element | null = null
    const onFocusIn = (event: FocusEvent): void => {
      lastFocus = event.target instanceof Element ? event.target : null
      kick()
    }
    // Focus leaving, or a key turning a clicked button's focus into keyboard focus: the header actions may show or hide.
    const onFocusOut = (): void => kick()
    const handBack = (grid: Element): void => {
      const active = document.activeElement
      if (
        !lastFocus ||
        !grid.contains(lastFocus) ||
        (active && active !== document.body && !grid.contains(active))
      ) {
        return
      }
      foldOwner(grid)?.focus({ preventScroll: true })
    }
    const mutations = new MutationObserver((records) => {
      let fold = false
      let seen = false
      for (const record of records) {
        if (root.contains(record.target)) {
          continue
        }
        seen = true
        if (record.type === 'attributes' && FOLDING.has(record.attributeName ?? '')) {
          fold = true
          if (
            record.attributeName === 'inert' &&
            record.target instanceof Element &&
            record.target.hasAttribute('inert')
          ) {
            handBack(record.target)
          }
        }
      }
      if (seen) {
        kick(fold)
      }
    })
    mutations.observe(content, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: WATCHED
    })
    // Resize callbacks run after layout and before paint: place the glass now, so a fold that also moves scrollTop
    // (a stuck header's rows leaving) never paints one frame with the glass left at the old content offset.
    const sizes = new ResizeObserver(() => {
      if (raf) {
        cancelAnimationFrame(raf)
      }
      step()
    })
    sizes.observe(content)
    const onScroll = (): void => kick()
    scroller?.addEventListener('scroll', onScroll, { passive: true })
    const onOver = (event: PointerEvent): void => {
      const card =
        event.target instanceof Element
          ? event.target.closest('[data-worktree-card-surface]')
          : null
      if (card !== hovered) {
        hovered = card
        kick()
      }
    }
    const onLeave = (): void => {
      if (hovered) {
        hovered = null
        kick()
      }
    }
    const onGhost = (event: Event): void => {
      const follow = event instanceof CustomEvent ? event.detail?.follow : undefined
      if (typeof follow === 'function') {
        driver.follow(follow)
      }
      kick(true)
    }
    content.addEventListener('pointerover', onOver)
    content.addEventListener('pointerleave', onLeave)
    content.addEventListener('glass-tree-fold-ghost', onGhost)
    // A summary located an item: open what is still folded on its path and focus its row.
    const onLocate = (): void => returnToCurrent(content, () => contextRef.current)
    content.addEventListener('glass-tree-locate', onLocate)
    const onKey = (event: KeyboardEvent): void => {
      onTreeKeyDown(event, () => contextRef.current)
      kick()
    }
    content.addEventListener('keydown', onKey)
    content.addEventListener('focusin', onFocusIn)
    content.addEventListener('focusout', onFocusOut)
    // A click on a workspace's title line (not its controls) folds or unfolds it; the title takes focus, as a click
    // on its text would, so a fold never leaves focus in the rows it hides or on another level.
    const onTitleClick = (event: MouseEvent): void => {
      const target = event.target instanceof Element ? event.target : null
      const line = target?.closest('[data-worktree-card-hover-trigger]')
      // Only the clicks the card turns into a fold (it has a session list, no modifier); others open the workspace.
      if (
        !line ||
        event.metaKey ||
        event.shiftKey ||
        event.ctrlKey ||
        event.altKey ||
        target?.closest('button,a,input,textarea,[role=button],[contenteditable=true]') ||
        !line
          .closest('[data-worktree-card-surface]')
          ?.querySelector('[data-worktree-agent-mark-stack]')
      ) {
        return
      }
      const title = line.querySelector<HTMLElement>(
        "[data-worktree-title-inline-rename][tabindex='0']"
      )
      if (title) {
        requestAnimationFrame(() => title.isConnected && title.focus({ preventScroll: true }))
      }
    }
    content.addEventListener('click', onTitleClick)
    step()
    return () => {
      cancelAnimationFrame(raf)
      mutations.disconnect()
      sizes.disconnect()
      scroller?.removeEventListener('scroll', onScroll)
      content.removeEventListener('pointerover', onOver)
      content.removeEventListener('pointerleave', onLeave)
      content.removeEventListener('glass-tree-fold-ghost', onGhost)
      content.removeEventListener('glass-tree-locate', onLocate)
      content.removeEventListener('keydown', onKey)
      content.removeEventListener('focusin', onFocusIn)
      content.removeEventListener('focusout', onFocusOut)
      content.removeEventListener('click', onTitleClick)
      for (const el of content.querySelectorAll('[data-glass-holds-arc],[data-glass-current]')) {
        el.removeAttribute('data-glass-holds-arc')
        el.removeAttribute('data-glass-current')
      }
      kickRef.current = () => {}
    }
  }, [])

  // Store changes that move the selection without touching the list's DOM (a project folding around it).
  useLayoutEffect(() => {
    kickRef.current(true)
  }, [context.activeRepoId, context.activeHostId, context.hasCurrent])

  const onReturn = (event: React.MouseEvent): void => {
    event.stopPropagation()
    const content = rootRef.current?.parentElement
    if (content) {
      returnToCurrent(content, () => contextRef.current)
    }
  }

  return (
    <div ref={rootRef} data-glass-tree-layer="" aria-hidden={false} role="presentation">
      <div ref={groupsRef} data-glass-groups="" aria-hidden="true" />
      <div ref={glassRef} data-glass-select="" data-mode="none" aria-hidden="true">
        <span ref={glassInnerRef} data-glass-select-glass="" />
      </div>
      <div ref={arcRef} data-glass-marker="" data-mode="none" aria-hidden="true">
        <span ref={arcInnerRef} data-glass-marker-arc="" />
      </div>
      <button
        ref={hitRef}
        type="button"
        tabIndex={-1}
        hidden
        data-glass-return=""
        aria-label={t('sidebar.glassReturnToCurrent', 'Return to the current session')}
        title={t('sidebar.glassReturnToCurrent', 'Return to the current session')}
        onPointerDown={(event) => event.stopPropagation()}
        onMouseDown={(event) => event.stopPropagation()}
        onClick={onReturn}
      />
      {/* Filled only by glass-tree-project-fold (frozen, inert pictures of a project's leaving rows). */}
      <div data-glass-ghosts="" aria-hidden="true" />
    </div>
  )
}

/** The marker's hit lane: the holder row's left gutter, full row height, only while a parent holds the marker. */
function placeReturnLane(
  content: HTMLElement,
  hit: HTMLButtonElement | null,
  holder: ReturnType<SelectionDriver['holder']>
): void {
  if (!hit) {
    return
  }
  for (const el of content.querySelectorAll('[data-glass-holds-arc]')) {
    el.removeAttribute('data-glass-holds-arc')
  }
  const resolved = holder?.mode === 'arc' ? resolveHolderElement(content, holder) : null
  if (!resolved || !holder) {
    hit.hidden = true
    return
  }
  resolved.setAttribute('data-glass-holds-arc', '')
  const cr = content.getBoundingClientRect()
  const rr = resolved.getBoundingClientRect()
  const lane =
    holder.kind === 'project'
      ? { left: 4, width: 11 }
      : holder.kind === 'workspace'
        ? { left: 16, width: 11 }
        : { left: 32, width: 11 }
  hit.hidden = false
  hit.style.transform = `translate(${lane.left}px, ${(rr.top - cr.top).toFixed(2)}px)`
  hit.style.width = `${lane.width}px`
  hit.style.height = `${rr.height.toFixed(2)}px`
}

function resolveHolderElement(
  content: HTMLElement,
  holder: NonNullable<ReturnType<SelectionDriver['holder']>>
): HTMLElement | null {
  if (holder.kind === 'project') {
    return projectHeader(content, holder.key)
  }
  if (holder.kind === 'workspace') {
    return (
      content
        .querySelector(`[data-worktree-host-identity="${CSS.escape(holder.key.slice(2))}"]`)
        ?.querySelector<HTMLElement>('[data-worktree-card-hover-trigger]') ?? null
    )
  }
  return content.querySelector(`[data-glass-row-key="${CSS.escape(holder.key)}"]`)
}

export { resolveHolder }
