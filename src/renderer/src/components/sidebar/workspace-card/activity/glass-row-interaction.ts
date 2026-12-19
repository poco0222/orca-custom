import type React from 'react'
import { logoHover } from '@/components/agent/status/logo-motion'
import { useGlassTheme } from '@/lib/glass-theme'
import { useGlassTreeMode } from '../../glass-tree/use-glass-tree-mode'
export { glassRowKey } from '../../glass-tree/glass-tree-selection'
import { useAppStore } from '@/store'
import type { DashboardAgentRow as DashboardAgentRowData } from '@/components/dashboard/rows/dashboard-agent-row'
import { getFocusedAgentPaneKeyForWorktree } from './focused-agent-row-highlight'

/** When each parent row was last activated by a press (the double-click guard), by pane. */
const lastActivatedAt = new Map<string, number>()
const DOUBLE_PRESS_MS = 600

/** Whether a row's pane is the focused one right now (read from the store at press time, not the last render). */
export function isPaneActiveNow(agent: Pick<DashboardAgentRowData, 'paneKey' | 'tab'>): boolean {
  return (
    getFocusedAgentPaneKeyForWorktree(useAppStore.getState(), agent.tab.worktreeId) ===
    agent.paneKey
  )
}

/**
 * A press on a parent session in the glass tree (V10): not active, it opens the chat and unfolds a folded branch (an
 * open one stays open); active, it folds or unfolds. The second click of a double-click that just activated the row
 * is the same gesture and never folds back.
 */
export function glassParentPress(
  event: React.MouseEvent | undefined,
  row: {
    active: () => boolean
    paneKey: string
    expanded: boolean
    toggle: () => void
    activate: (event?: React.MouseEvent) => void
    /** Outside the tree's target (classic, v1 cards): the app's own press, read at render time. */
    legacy?: { highlighted: boolean }
  }
): void {
  event?.stopPropagation()
  if (row.legacy) {
    if (event && event.detail > 1) {
      return
    }
    if (row.legacy.highlighted || !row.expanded) {
      row.toggle()
    }
    if (!row.legacy.highlighted) {
      row.activate(event)
    }
    return
  }
  const now = performance.now()
  if (!row.active()) {
    lastActivatedAt.set(row.paneKey, now)
    if (!row.expanded) {
      row.toggle()
    }
    row.activate(event)
    return
  }
  const at = lastActivatedAt.get(row.paneKey)
  if (event && event.detail > 1 && at !== undefined && now - at < DOUBLE_PRESS_MS) {
    return
  }
  row.toggle()
}

/** Hovering a running session's row turns its brand logo; leaving lets it coast home. */
export function glassLogoHover(
  key: string | null,
  agent: string | null | undefined,
  state: string
): Pick<React.HTMLAttributes<HTMLElement>, 'onPointerEnter' | 'onPointerLeave'> {
  if (!key) {
    return {}
  }
  return {
    onPointerEnter: state === 'working' ? () => logoHover(key, agent, true) : undefined,
    onPointerLeave: () => logoHover(key, agent, false)
  }
}

/** A row's glass look (a glass theme, not a send target) and whether it sits in the glass tree's target. */
export function useGlassRow(sendTarget: unknown): { glass: boolean; tree: boolean } {
  const glass = useGlassTheme() && !sendTarget
  return { glass, tree: useGlassTreeMode() }
}
