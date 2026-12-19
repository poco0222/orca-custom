// Geometry of the glass tree's selection: holders (which row or level holds it), their rects in content
// coordinates, clipping and the easing shared with the fold. The per-frame driver is glass-tree-selection.ts.

export type GlassRect = {
  top: number
  left: number
  width: number
  height: number
  radius: number
  glass: number
  arc: number
}
export type GlassHolder = {
  key: string
  mode: 'row' | 'arc'
  kind: 'session' | 'agent' | 'parent' | 'workspace' | 'project'
}
export type Resolved = { holder: GlassHolder; element: HTMLElement }

export const FOLD_MS = 280
export const SUB_GLASS_PAD = 7
export const ARC_W = 2
export const ARC_H = 12
// Lanes measured from the content box (the scroll root's 4px inset is already off): project, workspace, session.
export const ARC_X = { project: 8, workspace: 20, parent: 36 } as const
export const KEYS = ['top', 'left', 'width', 'height', 'radius', 'glass', 'arc'] as const

export function bezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const cx = 3 * x1
  const bx = 3 * (x2 - x1) - cx
  const ax = 1 - cx - bx
  const cy = 3 * y1
  const by = 3 * (y2 - y1) - cy
  const ay = 1 - cy - by
  const X = (t: number): number => ((ax * t + bx) * t + cx) * t
  const Y = (t: number): number => ((ay * t + by) * t + cy) * t
  const dX = (t: number): number => (3 * ax * t + 2 * bx) * t + cx
  return (x) => {
    if (x <= 0) {
      return 0
    }
    if (x >= 1) {
      return 1
    }
    let t = x
    for (let i = 0; i < 8; i++) {
      const d = dX(t)
      if (Math.abs(d) < 1e-6) {
        break
      }
      t -= (X(t) - x) / d
    }
    return Y(Math.min(1, Math.max(0, t)))
  }
}
export const ease = bezier(0.33, 0, 0.2, 1)
export const sine = (x: number): number => (1 - Math.cos(Math.PI * x)) / 2
export const smooth = (a: number, b: number, x: number): number =>
  sine(Math.min(1, Math.max(0, (x - a) / (b - a))))
export const lerp = (a: number, b: number, m: number): number => a + (b - a) * m
// Peak speed of each travel curve per unit of its moving window (sine windows; the ease bezier measured).
const PEAK = { fold: Math.PI / 2, unfold: Math.PI / 2 / 0.6, step: Math.PI / 2 / 0.55, tween: 2.61 }
/** A long trip takes longer so its peak stays under 1.5px/ms x speed (25px a 60Hz frame); short trips keep their clock. A
 *  fold keeps its 30% lead in real time and stretches only its moving window. A glide that would need more than
 *  twice its clock fades in place instead (0), as the draft's far moves do; a fold or unfold always travels. */
export const travelMs = (
  ms: number,
  distance: number,
  kind: keyof typeof PEAK,
  speed = 1
): number => {
  const need = (kind === 'fold' ? 0.3 * ms : 0) + (Math.abs(distance) * PEAK[kind]) / (1.5 * speed)
  return kind === 'tween' && need > 2 * ms ? 0 : Math.max(ms, need)
}
const mapRect = (f: (k: (typeof KEYS)[number]) => number): GlassRect => ({
  top: f('top'),
  left: f('left'),
  width: f('width'),
  height: f('height'),
  radius: f('radius'),
  glass: f('glass'),
  arc: f('arc')
})
export const diffRect = (a: GlassRect, b: GlassRect): GlassRect => mapRect((k) => a[k] - b[k])
export const addRect = (a: GlassRect, d: GlassRect, k: number): GlassRect =>
  mapRect((key) => a[key] + d[key] * k)
export const lerpRect = (a: GlassRect, b: GlassRect, m: number): GlassRect =>
  mapRect((k) => lerp(a[k], b[k], m))
/** A drawn rect carried by how far its source moved since last frame (a scroll the list itself made), only for a
 *  source seen through a fold's picture and only when the glass sat on it as the picture was taken. */
export function carried(
  r: GlassRect | null,
  live: GlassRect | null,
  last: GlassRect | null,
  base: GlassRect | undefined
): GlassRect | null {
  if (!r || !live || !last || !base || Math.abs(base.top - last.top) > 1) {
    return r
  }
  return Math.abs(live.top - last.top) > 0.5 ? { ...r, top: r.top + live.top - last.top } : r
}

export const reducedMotion = (): boolean =>
  document.documentElement.hasAttribute('data-reduce-effects') ||
  matchMedia('(prefers-reduced-motion: reduce)').matches

export const ROW = '[data-workspace-agent-row]'
export const CLIP = '.compact-agent-expansion-grid'

/** A row is out of sight when any branch it sits in is closed (closing rows are clipped, not counted). */
export function inClosedBranch(el: Element, stop: Element): boolean {
  for (let e = el.parentElement; e && e !== stop; e = e.parentElement) {
    if (e.hasAttribute('inert')) {
      return true
    }
  }
  return false
}
export function rowKey(el: HTMLElement): string {
  return el.dataset.glassRowKey ?? ''
}
/** Row identity as an attribute value (sub-agent keys carry a NUL, which selectors cannot name). */
export function glassRowKey(paneKey: string): string {
  return paneKey.replaceAll('\u0000', '|')
}
export function cardOf(el: Element): HTMLElement | null {
  return el.closest<HTMLElement>('[data-worktree-card-surface]')
}
export function cardKey(card: HTMLElement): string {
  return (
    card.closest<HTMLElement>('[data-worktree-host-identity]')?.dataset.worktreeHostIdentity ?? ''
  )
}
export function parentRowOf(el: HTMLElement): HTMLElement | null {
  let grid = el.closest(CLIP)
  // An idle child sits in the idle group's own grid, inside its parent's children: its parent is that session.
  if (grid?.parentElement?.matches('.worktree-agent-lineage-children')) {
    grid = grid.parentElement.closest(CLIP)
  }
  const branch = grid?.parentElement
  if (!branch || branch.closest('[data-compact-agent-list]') === null) {
    return null
  }
  const own = branch.querySelector<HTMLElement>(`:scope > ${ROW}, :scope > * > ${ROW}`)
  return own && own !== el ? own : null
}

export type GlassContext = {
  /** The repo holding the active workspace, for a project that is folded around it. */
  activeRepoId: string | null
  /** The active workspace's host: a project checked out on several hosts has one header per host. */
  activeHostId: string | null
  /** Whether the active workspace shows an agent session right now. */
  hasCurrent: boolean
}

/** Where the selection lives now: the current row, or the nearest visible parent as a marker. */
export function resolveHolder(content: HTMLElement, ctx: GlassContext): Resolved | null {
  if (!ctx.hasCurrent) {
    return null
  }
  const rows = content.querySelectorAll<HTMLElement>(`${ROW}[data-focused-agent-pane='true']`)
  let current: HTMLElement | null = null
  for (const row of rows) {
    if (!inClosedBranch(row, content)) {
      current = row
      break
    }
    current ??= row
  }
  if (current && !inClosedBranch(current, content)) {
    const agent = current.closest('.worktree-agent-lineage-children') !== null
    return {
      holder: { key: rowKey(current), mode: 'row', kind: agent ? 'agent' : 'session' },
      element: current
    }
  }
  // Hidden: climb parent sessions first, then the workspace, then the project.
  let parent = current ? parentRowOf(current) : null
  if (!current) {
    parent = content.querySelector<HTMLElement>(`${ROW}[data-contains-focused-agent='true']`)
  }
  while (parent && inClosedBranch(parent, content)) {
    parent = parentRowOf(parent)
  }
  if (parent) {
    return { holder: { key: rowKey(parent), mode: 'arc', kind: 'parent' }, element: parent }
  }
  const card =
    (current && cardOf(current)) ??
    content.querySelector<HTMLElement>(
      "[data-worktree-card-surface][data-worktree-card-active='primary']"
    )
  if (card) {
    const title = card.querySelector<HTMLElement>('[data-worktree-card-hover-trigger]')
    if (title) {
      return {
        holder: { key: `w:${cardKey(card)}`, mode: 'arc', kind: 'workspace' },
        element: title
      }
    }
  }
  if (ctx.activeRepoId) {
    // Only a project really folded around the session holds the marker: an open header whose rows are scrolled
    // out of the virtual window is not a fold, and another host's copy of the project is not this one.
    // An unstamped active workspace is a local one (as the sidebar reads an unqualified row).
    const key = `p:${ctx.activeHostId ?? 'local'}\u0001${ctx.activeRepoId}`
    const header = projectHeader(content, key, true)
    if (header) {
      return { holder: { key, mode: 'arc', kind: 'project' }, element: header }
    }
  }
  return null
}

/** A project holder's header (key `p:<host>\u0001<repo>`): this host's copy, optionally only while folded. */
export function projectHeader(
  content: ParentNode,
  key: string,
  foldedOnly = false
): HTMLElement | null {
  const [host, repoId] = key.slice(2).split('\u0001')
  // A header stands for its member registrations (clones or hosts grouped as one project); the drag anchor's id
  // alone would miss a session living in another member.
  // Visual identity, not the drag one: a host section's repeated copy has no drag id but is still this project.
  const headers = Array.from(content.querySelectorAll<HTMLElement>('[data-glass-project]')).filter(
    (h) =>
      (h.dataset.repoHeaderMembers ?? h.dataset.glassProject ?? '').split('\n').includes(repoId)
  )
  const onHost = (h: HTMLElement): boolean => {
    const own = h.dataset.repoHeaderHost
    const shown = h.dataset.repoHeaderHosts?.split('\n')
    return own ? own === host : !shown || shown.includes(host)
  }
  // A header for one host never stands in for another: when this host's copy is not mounted (scrolled out, or its
  // section folded or filtered away) nothing holds the marker until it is.
  return (
    headers.find(
      (h) => onHost(h) && (!foldedOnly || h.getAttribute('aria-expanded') === 'false')
    ) ?? null
  )
}

export function findElement(content: HTMLElement, holder: GlassHolder): HTMLElement | null {
  if (holder.kind === 'project') {
    return projectHeader(content, holder.key)
  }
  if (holder.kind === 'workspace') {
    const option = content.querySelector<HTMLElement>(
      `[data-worktree-host-identity="${CSS.escape(holder.key.slice(2))}"]`
    )
    return option?.querySelector<HTMLElement>('[data-worktree-card-hover-trigger]') ?? null
  }
  return content.querySelector<HTMLElement>(
    `${ROW}[data-glass-row-key="${CSS.escape(holder.key)}"]`
  )
}

/** The holder's rect in content coordinates this frame, clipped as its content is clipped. */
export function targetRect(
  content: HTMLElement,
  holder: GlassHolder,
  el?: HTMLElement | null
): GlassRect | null {
  const row = el ?? findElement(content, holder)
  if (!row || !row.isConnected) {
    return null
  }
  const cr = content.getBoundingClientRect()
  const rr = row.getBoundingClientRect()
  let top = rr.top
  let bottom = rr.bottom
  for (let e = row.parentElement; e && e !== content; e = e.parentElement) {
    if (e.parentElement?.matches(CLIP) || e.hasAttribute('data-glass-clip')) {
      const c = e.getBoundingClientRect()
      top = Math.max(top, c.top)
      bottom = Math.min(bottom, c.bottom)
    }
  }
  if (holder.mode === 'row') {
    if (bottom < top) {
      top = bottom
    }
    const logo = holder.kind === 'agent' ? row.querySelector(':scope > span:first-child') : null
    const left = logo ? logo.getBoundingClientRect().left - SUB_GLASS_PAD : rr.left
    return {
      top: top - cr.top,
      left: left - cr.left,
      width: rr.right - left,
      height: bottom - top,
      radius: 10,
      glass: 1,
      arc: 0
    }
  }
  const mid = rr.top + rr.height / 2
  const t = Math.max(mid - ARC_H / 2, top)
  const b = Math.min(mid + ARC_H / 2, bottom)
  const lane =
    holder.kind === 'project'
      ? ARC_X.project
      : holder.kind === 'workspace'
        ? ARC_X.workspace
        : ARC_X.parent
  return {
    top: t - cr.top,
    left: lane,
    width: ARC_W,
    height: Math.max(0, b - t),
    radius: ARC_W / 2,
    glass: 0,
    arc: 1
  }
}

/** Does the vertical stretch between two rects pass any visible sub-agent row (its connectors)? */
export function crossesSubRows(content: HTMLElement, a: GlassRect, b: GlassRect): boolean {
  const cr = content.getBoundingClientRect()
  const top = Math.min(a.top, b.top)
  const bottom = Math.max(a.top + a.height, b.top + b.height)
  for (const el of content.querySelectorAll<HTMLElement>(
    `.worktree-agent-lineage-children ${ROW}`
  )) {
    const r = el.getBoundingClientRect()
    let y0 = r.top - cr.top
    let y1 = r.bottom - cr.top
    for (let k = el.parentElement; k && k !== content; k = k.parentElement) {
      if (k.parentElement?.matches(CLIP)) {
        const c = k.getBoundingClientRect()
        y0 = Math.max(y0, c.top - cr.top)
        y1 = Math.min(y1, c.bottom - cr.top)
      }
    }
    if (y1 - y0 > 0.5 && y1 > top + 0.5 && y0 < bottom - 0.5) {
      return true
    }
  }
  return false
}
