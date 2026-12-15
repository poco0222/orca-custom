import { useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Ellipsis } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { useNativeChatPickerFocusReturn } from '../focus/native-chat-picker-focus-return'

export type NativeChatComposerControl = {
  id: string
  content: ReactNode
  /** Lower priorities give way first; absent pins a control beside Send. */
  priority?: number
  overflow?: (close: () => void) => ReactNode
}

type Layout = { compact: boolean; compactLeft: boolean; hidden: string[]; terminal: boolean }

export function NativeChatComposerToolbar({
  left,
  middle,
  right,
  primary,
  focusComposer,
  mergedFooter = false
}: {
  left: NativeChatComposerControl[]
  middle?: ReactNode
  right: NativeChatComposerControl[]
  primary?: ReactNode
  focusComposer?: () => void
  mergedFooter?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const root = useRef<HTMLDivElement>(null)
  const leftGroupRef = useRef<HTMLDivElement>(null)
  const middleRef = useRef<HTMLDivElement>(null)
  const rightGroupRef = useRef<HTMLDivElement>(null)
  const primaryRef = useRef<HTMLDivElement>(null)
  const moreRef = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState<Layout>({
    compact: false,
    compactLeft: false,
    hidden: [],
    terminal: false
  })
  const [open, setOpen] = useState(false)
  const menuControls = useRef<string[]>([])
  const focusReturn = useNativeChatPickerFocusReturn(focusComposer, true)
  const controls = [...left, ...right]
  const measure = useEffectEvent(() => {
    const bar = root.current
    if (!bar || bar.clientWidth === 0) {
      return
    }
    const nodes = Array.from(bar.querySelectorAll<HTMLElement>('[data-composer-control]'))
    const nodeById = new Map(nodes.map((node) => [node.dataset.composerControl!, node]))
    const hasNodeContent = (id: string): boolean => Boolean(nodeById.get(id)?.childElementCount)
    bar.dataset.terminal = 'false'
    const widths = new Map<string, number>()
    const gap = (element: Element | null): number =>
      element ? Number.parseFloat(getComputedStyle(element).columnGap) || 0 : 0
    const leftGap = gap(leftGroupRef.current)
    const rightGap = gap(rightGroupRef.current)
    const groupGap = gap(bar)
    const primaryWidth = primaryRef.current?.getBoundingClientRect().width ?? 0
    const moreWidth = moreRef.current?.getBoundingClientRect().width ?? 0
    const middleNode = middleRef.current
    const hasMiddle = Boolean(middleNode && middleNode.childElementCount > 0)
    const middleMinEl = hasMiddle
      ? middleNode!.querySelector<HTMLElement>('[data-composer-workspace-min]')
      : null
    const middleMinWidth = hasMiddle
      ? (middleMinEl?.getBoundingClientRect().width ||
          middleNode!.getBoundingClientRect().width ||
          0) + (mergedFooter ? 10 : 0)
      : 0
    const required = (hidden: string[]): number => {
      const shown = (items: NativeChatComposerControl[]) =>
        items.filter(
          (item) => !hidden.includes(item.id) && (!mergedFooter || hasNodeContent(item.id))
        )
      const leading = shown(left)
      const trailing = shown(right)
      const more = hidden.length > 0 || open
      const hasLeft = leading.length > 0 || more
      const hasRight = trailing.length > 0 || primary !== undefined
      const leftWidth =
        leading.reduce((sum, item) => sum + (widths.get(item.id) ?? 0), 0) +
        (more ? moreWidth : 0) +
        Math.max(0, leading.length + Number(more) - 1) * leftGap
      const rightWidth =
        trailing.reduce((sum, item) => sum + (widths.get(item.id) ?? 0), 0) +
        primaryWidth +
        Math.max(0, trailing.length + Number(primary !== undefined) - 1) * rightGap
      const slotCount = Number(hasLeft) + Number(hasMiddle) + Number(hasRight)
      return leftWidth + middleMinWidth + rightWidth + Math.max(0, slotCount - 1) * groupGap
    }
    let next: Layout = { compact: false, compactLeft: false, hidden: [], terminal: false }
    // Probe the same mounted controls before paint; hidden controls retain their natural measure.
    const stages: { compactLeft: boolean; compact: boolean }[] = open
      ? [{ compactLeft: mergedFooter, compact: true }]
      : mergedFooter
        ? [
            { compactLeft: false, compact: false },
            { compactLeft: true, compact: false },
            { compactLeft: true, compact: true }
          ]
        : [
            { compactLeft: false, compact: false },
            { compactLeft: false, compact: true }
          ]
    for (const { compactLeft, compact } of stages) {
      bar.dataset.compactLeft = String(compactLeft)
      bar.dataset.compact = String(compact)
      for (const node of nodes) {
        widths.set(node.dataset.composerControl!, node.getBoundingClientRect().width)
      }
      next = {
        compact,
        compactLeft,
        hidden: open ? [...menuControls.current] : [],
        terminal: false
      }
      if (required(next.hidden) <= bar.clientWidth) {
        break
      }
      if (compact) {
        const active = nodes.find((node) => node.querySelector('[aria-expanded="true"]'))?.dataset
          .composerControl
        const candidates = controls
          .filter(
            (item) =>
              item.priority !== undefined &&
              item.id !== active &&
              !next.hidden.includes(item.id) &&
              (!mergedFooter || hasNodeContent(item.id))
          )
          .sort((a, b) => a.priority! - b.priority!)
        for (const item of candidates) {
          if (required(next.hidden) <= bar.clientWidth) {
            break
          }
          next.hidden.push(item.id)
        }
        next.terminal = required(next.hidden) > bar.clientWidth
        bar.dataset.terminal = String(next.terminal)
        const atomicWidth = Math.max(
          primaryRef.current?.getBoundingClientRect().width ?? 0,
          moreWidth,
          middleMinWidth,
          ...controls
            .filter((item) => !next.hidden.includes(item.id))
            .map((item) => widths.get(item.id) ?? 0)
        )
        const host = bar.closest<HTMLElement>('[data-composer-field]')
        const atomic = `${atomicWidth}px`
        if (host && host.style.getPropertyValue('--composer-atomic-width') !== atomic) {
          host.style.setProperty('--composer-atomic-width', atomic)
        }
      }
    }
    // An open menu keeps its actions mounted through resize until the user dismisses it.
    if (open) {
      menuControls.current = next.hidden
    }
    bar.dataset.compactLeft = String(next.compactLeft)
    bar.dataset.compact = String(next.compact)
    setLayout((previous) =>
      previous.compact === next.compact &&
      previous.compactLeft === next.compactLeft &&
      previous.hidden.join() === next.hidden.join() &&
      previous.terminal === next.terminal
        ? previous
        : next
    )
  })
  useLayoutEffect(() => measure(), [open])
  useLayoutEffect(() => {
    const bar = root.current
    if (!bar) {
      return
    }
    const resize = new ResizeObserver(() => measure())
    const observe = (): void => {
      resize.disconnect()
      resize.observe(bar)
      const host = bar.closest('[data-composer-field]')
      if (host) {
        resize.observe(host)
      }
      for (const node of bar.querySelectorAll<HTMLElement>('[data-composer-control]')) {
        resize.observe(node)
      }
      const middleMin = middleRef.current?.querySelector<HTMLElement>(
        '[data-composer-workspace-min]'
      )
      if (middleMin) {
        resize.observe(middleMin)
      }
      if (primaryRef.current) {
        resize.observe(primaryRef.current)
      }
      if (moreRef.current) {
        resize.observe(moreRef.current)
      }
      measure()
    }
    const mutations = new MutationObserver(observe)
    mutations.observe(bar, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-expanded']
    })
    document.fonts?.addEventListener('loadingdone', observe)
    observe()
    return () => {
      resize.disconnect()
      mutations.disconnect()
      document.fonts?.removeEventListener('loadingdone', observe)
    }
  }, [])

  const renderControl = (item: NativeChatComposerControl): ReactNode => {
    const hidden = layout.hidden.includes(item.id)
    return (
      <div
        key={item.id}
        data-composer-control={item.id}
        aria-hidden={hidden || undefined}
        inert={hidden || undefined}
        className={`inline-flex w-max shrink-0 empty:hidden ${hidden ? 'pointer-events-none invisible absolute' : ''}`}
      >
        {item.content}
      </div>
    )
  }
  const more = layout.hidden.length > 0 || open
  return (
    <div
      ref={root}
      data-compact={layout.compact}
      data-compact-left={layout.compactLeft}
      data-terminal={layout.terminal}
      data-custom-composer-footer={mergedFooter ? '' : undefined}
      className={
        mergedFooter
          ? 'group/toolbar flex min-h-6 w-full min-w-0 items-center justify-between gap-1 overflow-x-clip text-chat-foreground-faint data-[terminal=false]:h-6 data-[terminal=true]:flex-wrap data-[terminal=true]:justify-end data-[terminal=true]:[&_[data-composer-primary-label]]:hidden data-[terminal=true]:[&_[data-composer-primary-icon]]:block data-[terminal=false]:[&_[data-composer-primary-icon]]:hidden data-[compact-left=true]:[&_[data-composer-left]_[data-composer-label]]:invisible data-[compact-left=true]:[&_[data-composer-left]_[data-composer-label]]:absolute data-[compact-left=true]:[&_[data-composer-left]_[data-composer-label]]:w-max data-[compact=true]:[&_[data-composer-label]]:invisible data-[compact=true]:[&_[data-composer-label]]:absolute data-[compact=true]:[&_[data-composer-label]]:w-max data-[compact=true]:[&_[data-composer-compact-icon]]:block data-[compact=false]:[&_[data-composer-compact-icon]]:hidden [&_[data-native-chat-context-usage]]:pointer-fine:size-6'
          : 'group/toolbar flex w-full items-center justify-between gap-2 text-chat-foreground-faint data-[terminal=true]:flex-wrap data-[terminal=true]:justify-end data-[terminal=true]:[&_[data-composer-primary-label]]:hidden data-[terminal=true]:[&_[data-composer-primary-icon]]:block data-[terminal=false]:[&_[data-composer-primary-icon]]:hidden data-[compact=true]:[&_[data-composer-label]]:invisible data-[compact=true]:[&_[data-composer-label]]:absolute data-[compact=true]:[&_[data-composer-label]]:w-max data-[compact=true]:[&_[data-composer-compact-icon]]:block data-[compact=false]:[&_[data-composer-compact-icon]]:hidden'
      }
    >
      <div
        ref={leftGroupRef}
        data-composer-left=""
        className={
          mergedFooter
            ? 'flex shrink-0 items-center gap-0.5 group-data-[terminal=true]/toolbar:contents [&:not(:has([data-composer-control]>*,[data-composer-more-visible]))]:hidden'
            : 'flex shrink-0 items-center gap-0.5 group-data-[terminal=true]/toolbar:contents'
        }
      >
        {left.map(renderControl)}
        <Popover
          open={open}
          onOpenChange={(value) => {
            menuControls.current = value ? layout.hidden : []
            setOpen(value)
          }}
        >
          <div
            ref={moreRef}
            data-composer-more-visible={more ? '' : undefined}
            inert={!more || undefined}
            aria-hidden={!more || undefined}
            className={more ? 'inline-flex shrink-0' : 'pointer-events-none invisible absolute'}
          >
            <PopoverTrigger asChild>
              <Button
                ref={focusReturn.triggerRef}
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={t('components.native-chat.composer.moreControls', 'More chat controls')}
              >
                <Ellipsis className="size-4" />
              </Button>
            </PopoverTrigger>
          </div>
          <PopoverContent
            side="top"
            align="start"
            className="w-72"
            onInteractOutside={focusReturn.onInteractOutside}
            onCloseAutoFocus={focusReturn.onCloseAutoFocus}
          >
            <div className="flex flex-col gap-2">
              {controls
                .filter((item) => layout.hidden.includes(item.id))
                .map((item) => (
                  <div key={item.id} className="flex items-center">
                    {item.overflow?.(() => {
                      focusReturn.notePick()
                      menuControls.current = []
                      setOpen(false)
                    }) ?? item.content}
                  </div>
                ))}
            </div>
          </PopoverContent>
        </Popover>
      </div>
      {middle !== undefined ? (
        <div
          ref={middleRef}
          data-composer-middle=""
          className="flex min-w-0 flex-1 items-center empty:hidden [[data-composer-left]:has([data-composer-control]>*,[data-composer-more-visible])+&]:before:mx-1 [[data-composer-left]:has([data-composer-control]>*,[data-composer-more-visible])+&]:before:h-2.5 [[data-composer-left]:has([data-composer-control]>*,[data-composer-more-visible])+&]:before:w-px [[data-composer-left]:has([data-composer-control]>*,[data-composer-more-visible])+&]:before:shrink-0 [[data-composer-left]:has([data-composer-control]>*,[data-composer-more-visible])+&]:before:bg-border [[data-composer-left]:has([data-composer-control]>*,[data-composer-more-visible])+&]:before:content-['']"
        >
          {middle}
        </div>
      ) : null}
      <div
        ref={rightGroupRef}
        data-composer-right=""
        className={
          mergedFooter
            ? 'ml-auto flex shrink-0 items-center gap-0.5 group-data-[terminal=true]/toolbar:contents [&:not(:has([data-composer-control]>*))]:hidden'
            : 'ml-auto flex shrink-0 items-center gap-1.5 group-data-[terminal=true]/toolbar:contents'
        }
      >
        {right.map(renderControl)}
        {primary !== undefined ? (
          <div ref={primaryRef} className="inline-flex shrink-0">
            {primary}
          </div>
        ) : null}
      </div>
    </div>
  )
}
