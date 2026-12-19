import { useAppStore } from '@/store'
import { FOLD_MS, reducedMotion, resolveHolder, type GlassContext } from './glass-tree-selection'

/** Open the folded level holding the marker. Returns false when nothing could be opened. */
export function openHolderLevel(element: HTMLElement, kind: string): boolean {
  if (kind === 'project') {
    if (element.getAttribute('aria-expanded') === 'false') {
      element.click()
      return true
    }
    return false
  }
  if (kind === 'workspace') {
    const stack = element
      .closest('[data-worktree-card-surface]')
      ?.querySelector<HTMLElement>("[data-worktree-agent-mark-stack][aria-expanded='false']")
    stack?.click()
    return Boolean(stack)
  }
  const more = element.querySelector<HTMLElement>("[data-glass-kids][data-shown='true']")
  // Children open but the current one folded behind the idle group: open the group.
  const idle = more
    ? null
    : element.parentElement?.querySelector<HTMLElement>(
        "[data-idle-child-agent-group][aria-expanded='false']"
      )
  ;(more ?? idle)?.click()
  return Boolean(more ?? idle)
}

/** Settle focus on a row once its branch has finished opening. */
export function focusTreeRow(row: HTMLElement): void {
  row.focus({ preventScroll: true })
  row.scrollIntoView({ block: 'nearest' })
  window.setTimeout(() => {
    if (row.isConnected) {
      row.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })
    }
  }, FOLD_MS + 40)
}

/** Expand the whole path to the current session, level by level (each level mounts the next), then focus it. */
let returnSerial = 0

export function returnToCurrent(content: HTMLElement, context: () => GlassContext): void {
  let tries = 0
  let revealed = false
  const serial = ++returnSerial
  // Focus this return itself moved (a level's own control focusing its row as it opens) is expected; focus the
  // user moved elsewhere between frames, or a later return, wins over this one.
  let expectedFocus = document.activeElement
  const superseded = (): boolean => {
    const now = document.activeElement
    return (
      serial !== returnSerial || (now !== expectedFocus && now !== null && now !== document.body)
    )
  }
  const step = (): void => {
    if (superseded()) {
      return
    }
    const resolved = resolveHolder(content, context())
    if (!resolved) {
      // Opening a level can leave the session's rows below the virtual window (another host section's copy of the
      // project opened first): let the list bring the current workspace in, on its own host, then carry on.
      const { activeWorktreeId, activeWorkspaceExecutionHostId, revealWorktreeInSidebar } =
        useAppStore.getState()
      if (tries > 0 && !revealed && activeWorktreeId) {
        revealed = true
        revealWorktreeInSidebar(activeWorktreeId, {
          behavior: 'auto',
          ...(activeWorkspaceExecutionHostId
            ? { executionHostId: activeWorkspaceExecutionHostId }
            : {})
        })
        expectedFocus = document.activeElement
        requestAnimationFrame(() => requestAnimationFrame(step))
      }
      return
    }
    if (resolved.holder.mode === 'row') {
      focusTreeRow(resolved.element)
      return
    }
    if (tries++ > 12 || !openHolderLevel(resolved.element, resolved.holder.kind)) {
      return
    }
    expectedFocus = document.activeElement
    requestAnimationFrame(() => requestAnimationFrame(step))
  }
  step()
}
