import type { GlassHolder } from './glass-tree-selection'

// The workspace as one group: a soft glass behind its title and rows while hovered, and a quiet accent tint on the
// workspace holding the current session. Painted under the rows (cards are transparent in the glass tree), so the
// selected row's glass sits on it and text is never covered. One backdrop per mounted card, so hovering from one
// workspace to the next cross-fades instead of jumping.
const LEFT = 16

function identity(card: Element): string {
  return (
    card.closest<HTMLElement>('[data-worktree-host-identity]')?.dataset.worktreeHostIdentity ?? ''
  )
}

export function syncGroupGlass(
  content: HTMLElement,
  pool: HTMLElement | null,
  hovered: Element | null,
  holder: GlassHolder | null
): void {
  if (!pool) {
    return
  }
  const cr = content.getBoundingClientRect()
  const currentKey =
    holder && holder.kind !== 'project'
      ? holder.kind === 'workspace'
        ? holder.key.slice(2)
        : (() => {
            const row = content.querySelector(`[data-glass-row-key="${CSS.escape(holder.key)}"]`)
            const card = row?.closest('[data-worktree-card-surface]')
            return card ? identity(card) : null
          })()
      : null
  const seen = new Set<string>()
  for (const card of content.querySelectorAll<HTMLElement>('[data-worktree-card-surface]')) {
    if (card.closest('[data-glass-tree-layer]')) {
      continue
    }
    const key = identity(card)
    if (!key || seen.has(key)) {
      continue
    }
    seen.add(key)
    let glass = pool.querySelector<HTMLElement>(`:scope > [data-key="${CSS.escape(key)}"]`)
    if (!glass) {
      glass = document.createElement('div')
      glass.dataset.key = key
      glass.dataset.glassGroup = ''
      pool.append(glass)
    }
    const r = card.getBoundingClientRect()
    let top = r.top
    let bottom = r.bottom
    const clip = card.closest('[data-glass-clip]')
    if (clip) {
      const c = clip.getBoundingClientRect()
      top = Math.max(top, c.top)
      bottom = Math.min(bottom, c.bottom)
    }
    // A lineage child card is indented past its connector; its glass starts where the elbow ends, never across it.
    const guide = card
      .closest('[data-worktree-lineage-row]')
      ?.querySelector(':scope > [data-worktree-lineage-guides] > [data-worktree-lineage-guide]')
    const left = Math.max(
      LEFT,
      r.left - cr.left,
      guide ? guide.getBoundingClientRect().right - cr.left : 0
    )
    glass.style.transform = `translate(${left.toFixed(2)}px, ${(top - cr.top).toFixed(2)}px)`
    glass.style.width = `${Math.max(0, r.right - cr.left - left).toFixed(2)}px`
    glass.style.height = `${Math.max(0, bottom - top).toFixed(2)}px`
    // A workspace with no agent session (a plain terminal) is still the current group.
    const current = key === currentKey || (!holder && card.dataset.worktreeCardActive === 'primary')
    glass.toggleAttribute('data-hover', card === hovered)
    glass.toggleAttribute('data-current', current)
    card.toggleAttribute('data-glass-current', current)
    // A lineage parent's title has a second line (its chip and the chevron); the tree lays both on one line.
    const title = card.querySelector(':scope [data-worktree-card-hover-trigger]')
    title?.toggleAttribute(
      'data-glass-meta',
      Boolean(title.querySelector(':scope > [data-worktree-card-meta-row]'))
    )
    // The card itself is transparent here: its list feedback (multi-select, lineage drop, open menu) moves onto
    // the group glass so it lines up with the tree instead of being erased.
    glass.toggleAttribute(
      'data-selected',
      card.hasAttribute('data-worktree-card-selected') ||
        (card.hasAttribute('data-worktree-card-active') && card.classList.contains('ring-1'))
    )
    glass.toggleAttribute('data-drop', card.hasAttribute('data-worktree-lineage-drop-target'))
    glass.toggleAttribute('data-menu', card.hasAttribute('data-worktree-card-menu-open'))
  }
  for (const glass of Array.from(pool.children)) {
    if (!(glass instanceof HTMLElement) || !seen.has(glass.dataset.key ?? '')) {
      glass.remove()
    }
  }
}

/** Marks project headers whose hover actions show without the pointer on the header (an action button with keyboard
 *  focus, or its menu open, the pointer then free to be in the menu), and headers that carry a signal: the title's
 *  mask follows both (no :has() in the stylesheet: it re-checked every header as cards mounted). */
export function syncHeaderActions(content: HTMLElement): void {
  const focused = document.activeElement
  const keyFocus = focused?.matches(':focus-visible') ? focused : null
  for (const header of content.querySelectorAll<HTMLElement>('[data-glass-project]')) {
    const actions = header.querySelector('[data-repo-header-actions]')
    header.toggleAttribute(
      'data-glass-actions-open',
      actions !== null &&
        ((keyFocus !== null && actions.contains(keyFocus)) ||
          actions.querySelector("[aria-expanded='true']") !== null)
    )
    // A quiet fold's time gives its place to the actions on hover; a live signal keeps its own.
    const signal = header.querySelector('[data-project-signal]')
    if (!signal) {
      header.removeAttribute('data-glass-signal')
    } else {
      header.setAttribute('data-glass-signal', signal.hasAttribute('data-glass-idle') ? 'idle' : '')
    }
  }
}
