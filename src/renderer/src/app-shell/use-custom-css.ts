import { CUSTOM_BUILD } from '../../../shared/custom-build'
import '../assets/glass-themes.css'
import { useEffect } from 'react'
import type { CustomCssSnapshot } from '../../../shared/custom-css'
import { applyCustomCssSheet, observeStudioPalette } from '@/lib/custom-css-sheet'
import { buildLighterCustomCssSheet } from '@/lib/custom-css-verified'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useAppStoreKey } from '@/store/use-app-store-keys'

/** Applies `custom.css` to this window while the setting is on, following edits live. */
export function useCustomCss(): void {
  const enabled = useAppStoreKey('settings', (settings) => settings?.customCssEnabled === true)

  useEffect(() => (CUSTOM_BUILD ? watchStudioPalette() : undefined), [])

  useEffect(() => {
    // Why: the paired web client cannot reach the host's profile folder.
    if (!CUSTOM_BUILD || !enabled || isWebClientLocation()) {
      return
    }
    let disposed = false
    let appliedCss: string | null = null
    const root = document.documentElement
    const apply = (snapshot: CustomCssSnapshot | undefined): void => {
      if (disposed || !snapshot || snapshot.css === appliedCss) {
        return
      }
      appliedCss = snapshot.css
      applyCustomCssSheet(document, snapshot.css ? buildLighterCustomCssSheet(snapshot.css) : null)
      root.removeAttribute('data-studio-sheet')
      root.toggleAttribute('data-studio-sheet', Boolean(snapshot.css?.includes('--oc-tone')))
    }
    let receivedChange = false
    const offChanged = window.api.customCss.onChanged((snapshot) => {
      receivedChange = true
      apply(snapshot)
    })
    void Promise.resolve(window.api.customCss.get())
      .then((snapshot) => {
        if (!receivedChange) {
          apply(snapshot)
        }
      })
      .catch((error: unknown) => console.warn('[custom-css] failed to load', error))
    return () => {
      disposed = true
      offChanged()
      root.removeAttribute('data-studio-sheet')
      applyCustomCssSheet(document, null)
    }
  }, [enabled])
}

const chat = '[data-native-chat-root]:not([data-native-chat-scheme])'
const answer = '[data-native-chat-message-author="agent"] .native-chat-markdown'
const totals = '[class~="group/chat-card"] > div > .tabular-nums'
const section = `${answer}, ${totals}`

function markSection(node: HTMLElement): void {
  if (node.matches(totals)) {
    const count = (kind: string): number =>
      Math.abs(Number(node.querySelector(`[style*="--git-decoration-${kind}"]`)?.textContent ?? 0))
    const added = count('added')
    const total = added + count('deleted')
    const valid = Number.isFinite(total) && total > 0
    if (valid) {
      node.style.setProperty('--oc-added', `${(100 * added) / total}%`)
    } else {
      node.style.removeProperty('--oc-added')
    }
    node.toggleAttribute('data-oc-ratio', valid)
    return
  }

  // Only promote an existing opening emphasis. Keep the transcript and its copy range intact.
  const lead = node.querySelector(':scope > p > strong')
  const previous = node.querySelector('[data-oc-lead]')
  if (previous !== lead) {
    previous?.removeAttribute('data-oc-lead')
  }
  if (lead) {
    const words = lead.textContent.trim()
    lead.toggleAttribute(
      'data-oc-lead',
      !lead.parentElement?.previousElementSibling &&
        !lead.previousSibling &&
        words.length <= 30 &&
        /[。！？.!?]$/.test(words)
    )
  }
}

const strip = '[data-tab-strip-scroller], [data-compact-agent-list]'
const active =
  '[data-tab-id][data-active="true"], [data-workspace-agent-row][data-focused-agent-pane="true"]'

// The glass tree moves its own single selection layer; the tab strip keeps this glide.
const rows = '[data-tab-id], [data-workspace-agent-row]:not([data-glass-tree] *)'

function glideSelection(old: Element): void {
  const group = old.closest(strip)
  if (!group || old.matches(active) || !old.matches(rows)) {
    return
  }
  const next = group.querySelector<HTMLElement>(active)
  if (
    !next ||
    next === old ||
    next.closest(strip) !== group ||
    next.matches(':focus-visible, [data-unfocused-split-group] *, [data-sidebar-tinted] *')
  ) {
    return
  }
  const from = old.getBoundingClientRect()
  const to = next.getBoundingClientRect()
  const [dx, dy] = [from.left - to.left, from.top - to.top]
  if (
    !to.width ||
    !from.width ||
    !(dx || dy) ||
    Math.abs(dx) > group.clientWidth ||
    Math.abs(dy) > 110
  ) {
    return
  }
  if (next.hasAttribute('data-glass-state') && (dx || Math.abs(dy) > 36)) {
    next.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 160, pseudoElement: '::after' })
    return
  }
  // The row's ::before draws parent/child connectors. Only move the decorative backplate.
  next.animate(
    [
      { transform: `translate(${dx}px, ${dy}px) scaleX(${from.width / to.width})` },
      { transform: 'none' }
    ],
    {
      id: 'oc-selection',
      pseudoElement: '::after',
      duration: 225,
      easing: 'cubic-bezier(.23,1,.32,1)'
    }
  )
}

function followPointer(signal: AbortSignal): void {
  let frame = 0
  let current: HTMLElement | null = null
  let label: HTMLElement | null = null
  const clear = (): void => {
    cancelAnimationFrame(frame)
    current?.style.removeProperty('--oc-line-top')
    current?.style.removeProperty('--oc-line-left')
    current?.style.removeProperty('--oc-pointer')
    label?.removeAttribute('data-oc-line')
    current = label = null
  }

  document.addEventListener(
    'pointermove',
    (event) => {
      const node =
        event.target instanceof Element &&
        event.target.closest<HTMLElement>(
          '[data-native-chat-code-block] pre[data-native-chat-code-content], [data-custom-composer-card]'
        )
      if (!node || event.pointerType === 'touch' || event.buttons || !node.closest(chat)) {
        clear()
        return
      }
      if (node !== current) {
        clear()
        current = node
        label =
          node.closest('[data-native-chat-code-block]')?.querySelector('[data-code-language]') ??
          null
      }
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (!node.isConnected || !document.getSelection()?.isCollapsed) {
          clear()
          return
        }
        const box = node.getBoundingClientRect()
        if (node.hasAttribute('data-custom-composer-card')) {
          node.style.setProperty(
            '--oc-pointer',
            `${event.clientX - box.left}px ${event.clientY - box.top}px`
          )
          return
        }
        const style = getComputedStyle(node)
        const step = Number.parseFloat(style.lineHeight)
        const padding = Number.parseFloat(style.paddingTop)
        const line = Math.floor((event.clientY - box.top - padding) / step)
        const top = padding + line * step
        if (
          !Number.isFinite(top) ||
          line < 0 ||
          top + step > box.height - Number.parseFloat(style.paddingBottom) + 1
        ) {
          clear()
          return
        }
        const left = node.scrollLeft
        if (node.style.getPropertyValue('--oc-line-top') === `${top}px`) {
          return
        }
        node.style.setProperty('--oc-line-top', `${top}px`)
        node.style.setProperty('--oc-line-left', `${left}px`)
        // A wrapped visual row has no reliable source line number.
        if (label && style.whiteSpace === 'pre') {
          label.dataset.ocLine = String(line + 1)
        } else {
          label?.removeAttribute('data-oc-line')
        }
      })
    },
    { signal, passive: true }
  )
  document.addEventListener(
    'pointerout',
    (event) => {
      if (
        current &&
        !(event.relatedTarget instanceof Node && current.contains(event.relatedTarget))
      ) {
        clear()
      }
    },
    { signal }
  )
  document.addEventListener('selectionchange', clear, { signal })
  document.addEventListener('pointerdown', clear, { signal, capture: true })
  document.addEventListener('scroll', clear, { signal, capture: true, passive: true })
  window.addEventListener('resize', clear, { signal })
  window.addEventListener('blur', clear, { signal })
  signal.addEventListener('abort', clear)
}

/** The local palette sheet opts in. Other themes and the web client keep the normal renderer. */
function watchStudioPalette(): () => void {
  let pointer: AbortController | undefined
  let activePalette = false
  const changes = new MutationObserver((records) => {
    const touched = new Set<HTMLElement>()
    for (const { type, target, oldValue, addedNodes } of records) {
      if (!target.isConnected) {
        continue
      }
      if (type === 'attributes') {
        if (pointer && oldValue === 'true' && target instanceof Element) {
          glideSelection(target)
        }
        continue
      }
      const parent = target instanceof Element ? target : target.parentElement
      // Streaming code tokens and terminal paints never add a heading or diff summary.
      if (parent?.closest('.xterm, [data-native-chat-code-block]')) {
        continue
      }
      const existing = parent?.closest<HTMLElement>(section)
      if (existing) {
        touched.add(existing)
        continue
      }
      for (const child of addedNodes) {
        if (!(child instanceof HTMLElement)) {
          continue
        }
        if (child.matches(section)) {
          touched.add(child)
        }
        if (child.childElementCount) {
          child.querySelectorAll<HTMLElement>(section).forEach((el) => touched.add(el))
        }
      }
    }
    touched.forEach(markSection)
  })
  const stop = (): void => {
    pointer?.abort()
    pointer = undefined
    changes.disconnect()
    activePalette = false
    document.querySelectorAll('[data-oc-lead]').forEach((el) => el.removeAttribute('data-oc-lead'))
    document.querySelectorAll<HTMLElement>('[data-oc-ratio]').forEach((el) => {
      el.removeAttribute('data-oc-ratio')
      el.style.removeProperty('--oc-added')
    })
  }
  return observeStudioPalette((mode) => {
    if (mode === 'off') {
      if (activePalette) {
        stop()
      }
      return
    }
    if (!activePalette) {
      activePalette = true
      document.querySelectorAll<HTMLElement>(section).forEach(markSection)
      changes.observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
        attributeOldValue: true,
        attributeFilter: ['data-active', 'data-focused-agent-pane']
      })
    }
    if (mode === 'still') {
      pointer?.abort()
      pointer = undefined
    } else if (!pointer) {
      pointer = new AbortController()
      followPointer(pointer.signal)
    }
  })
}
