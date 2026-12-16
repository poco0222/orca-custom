import { Dust, Bolt } from './NativeChatGlassIcons'
import { NativeChatGlassTarget, type TargetOptions } from './NativeChatGlassTarget'
import type { NativeChatHarnessSwitchControl } from '../structured/use-native-chat-harness-switch'
import { useState, type CSSProperties } from 'react'
import { ChevronDown } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import type {
  SessionOptionDescriptor,
  SessionOptionValue,
  SessionOptionSelectChoice
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { nativeChatSessionChoiceLabel } from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import { sayNativeChatSessionOptionTranslated as say } from './native-chat-session-option-labels-text'
import { effortSliderLevels } from './native-chat-effort-levels'
import { useNativeChatPickerFocusReturn } from '../../../composer/focus/native-chat-picker-focus-return'

const label = (choice: SessionOptionSelectChoice) =>
  nativeChatSessionChoiceLabel(choice, say, 'effort')
const speedName = (value: string) =>
  value === 'priority' ? 'fast' : value === 'default' ? 'standard' : value

export function NativeChatGlassEffort({
  options: live,
  target,
  pendingIds,
  onSet,
  focusComposer,
  blocked,
  isWorking
}: {
  target?: NativeChatHarnessSwitchControl
  options: readonly SessionOptionDescriptor[]
  pendingIds: ReadonlySet<string>
  onSet: (row: SessionOptionDescriptor, value: SessionOptionValue) => void
  focusComposer?: () => void
  blocked: boolean
  isWorking: boolean
}) {
  const focus = useNativeChatPickerFocusReturn(focusComposer)
  const [drag, setDrag] = useState<{ index: number; p: number; pointer: number } | null>(null)
  const [picked, setPicked] = useState<TargetOptions | null>(null)
  const options = target ? (picked?.options ?? []) : live
  const pending = target?.pendingSwitch
  const effort = options.find((o) => o.id === 'effort' && !o.action)
  const speed =
    options.find((o) => o.id === 'serviceTier' && !o.action) ??
    options.find((o) => o.id === 'fastMode' && !o.action)
  const levels = effort?.kind.type === 'select' ? effortSliderLevels(effort.kind.choices).stops : []
  const tiers =
    speed?.kind.type === 'select'
      ? speed.kind.choices
      : speed
        ? [
            { value: 'default', label: 'Standard' },
            { value: 'priority', label: 'Fast' }
          ]
        : []
  const current =
    effort?.valueSource === 'unknown' ? undefined : (effort?.kind.currentValue ?? pending?.effort)
  const index = levels.findIndex((l) => l.value === current)
  const tier =
    speed?.valueSource === 'unknown'
      ? undefined
      : speed?.kind.type === 'boolean'
        ? speed.kind.currentValue
          ? 'priority'
          : 'default'
        : (speed?.kind.currentValue ??
          pending?.serviceTier ??
          (pending?.fastMode === 'true' ? 'priority' : undefined))
  const speedIndex = tiers.findIndex((l) => l.value === tier)
  if (!target && !levels.length && !tiers.length) {
    return null
  }
  const name = speedName(tier ?? 'default')
  const n = Math.max(1, levels.length - 1)
  const i = Math.min(Math.max(0, levels.length - 1), drag?.index ?? Math.max(index, 0))
  const many = levels.length > 5 || (levels.length > 3 && levels.some((l) => label(l).length > 10))
  const enabled = (row?: SessionOptionDescriptor) =>
    row?.settable &&
    !blocked &&
    (!isWorking || row.transport === 'agent-session') &&
    !pendingIds.has(row.id)
  const write = (row: SessionOptionDescriptor | undefined, value?: SessionOptionValue) => {
    if (row && enabled(row) && value !== undefined) {
      if (
        row.valueSource !== 'unknown' &&
        row.valueSource !== 'default' &&
        row.kind.currentValue === value
      ) {
        return
      }
      focus.notePick()
      if (target) {
        picked?.set(row, value)
      } else {
        onSet(row, value)
      }
    }
  }
  const follow = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const f = Math.min(1, Math.max(0, (e.clientX - box.left - 12) / Math.max(1, box.width - 24)))
    const stop = Math.min(levels.length - 1, Math.round(f * n))
    const d = f - stop / n
    const ratio = (Math.abs(d) * n) / 0.3
    return {
      pointer: e.pointerId,
      index: stop,
      p: ratio < 1 ? stop / n + d * (0.6 + 0.4 * ratio) : f
    }
  }
  const level = levels[index]
    ? label(levels[index])
    : typeof current === 'string'
      ? nativeChatSessionChoiceLabel({ value: current, label: current }, say, 'effort')
      : say('notSet')
  const speedLabel =
    tiers[speedIndex]?.label ??
    (name === 'fast' ? say('fast') : name === 'ultrafast' ? 'Ultrafast' : (tier ?? say('notSet')))
  const hasLevel = levels.length > 0 || Boolean(pending?.effort)
  const hasSpeed = tiers.length > 0 || Boolean(tier)
  const title =
    [
      hasLevel ? `${say('effort')} · ${level}` : null,
      hasSpeed ? `${say('speed')} · ${speedLabel}` : null
    ]
      .filter(Boolean)
      .join(', ') || say('effort')
  return (
    <Popover
      onOpenChange={(open) => {
        if (!open) {
          setPicked(null)
          setDrag(null)
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className={`osp-pick osp-effort ${index === n ? 'osp-peak ' : ''}${name === 'ultrafast' ? 'osp-ignite' : ''}`}
          data-osp-role="effort"
          ref={focus.triggerRef}
          aria-label={title}
          title={title}
          style={{ '--ef': Math.max(index, 0) / n } as CSSProperties}
        >
          <svg className="osp-star" width="13" height="13" viewBox="0 0 13 13" aria-hidden="true">
            <path d="M6.5 0.6 7.25 5.75 11.9 6.5 7.25 7.25 6.5 12.4 5.75 7.25 1.1 6.5 5.75 5.75Z" />
          </svg>
          {hasLevel && (
            <span className="osp-lvlbox">
              <span className="osp-lvl">{level}</span>
              {levels.map((l) => (
                <span key={l.value} aria-hidden>
                  {label(l)}
                </span>
              ))}
            </span>
          )}
          {hasSpeed && (!hasLevel || name !== 'standard') && (
            <span className="osp-spart">
              {hasLevel && <span className="osp-sep">·</span>}
              <Bolt speed={name} />
              <span className="osp-slbl">{speedLabel}</span>
            </span>
          )}
          <ChevronDown className="osp-chev" size={11} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        sideOffset={10}
        collisionPadding={8}
        aria-label={title}
        onOpenAutoFocus={(e) => {
          const slider = (e.currentTarget as HTMLElement).querySelector<HTMLElement>(
            '[role=slider]'
          )
          if (slider) {
            e.preventDefault()
            slider.focus({ preventScroll: true })
          }
        }}
        className={`osp-pop osp-effort-pop ${many ? 'osp-many' : ''}`}
        style={{ '--osp-n1': n } as CSSProperties}
        onInteractOutside={focus.onInteractOutside}
        onCloseAutoFocus={focus.onCloseAutoFocus}
        onEscapeKeyDown={(event) => {
          if (drag) {
            event.preventDefault()
            setDrag(null)
          }
        }}
      >
        {target && <NativeChatGlassTarget target={target} publish={setPicked} />}
        {target && !levels.length && !tiers.length && (
          <div className="osp-ttl">{picked ? say('noEffortLevels') : title}</div>
        )}
        {levels.length > 0 && (
          <>
            <div className="osp-ttl">
              <span className={many ? (i === n ? 'osp-nm osp-bloom' : 'osp-nm') : ''}>
                {many || index === -1 ? (drag ? label(levels[i]) : level) : say('effort')}
              </span>
              <span className="osp-ds" title={levels[i]?.description}>
                {levels[i]?.description}
              </span>
            </div>
            <div
              role="slider"
              tabIndex={0}
              aria-label={say('effort')}
              aria-valuemin={0}
              aria-valuemax={levels.length - 1}
              aria-valuenow={i}
              aria-valuetext={drag ? label(levels[i]) : level}
              aria-disabled={!enabled(effort)}
              className={`osp-slider ${
                drag ? 'osp-dragging ' : ''
              }${levels[i]?.value === 'persistent' ? 'osp-breathe' : ''}`}
              style={{ '--osp-p': drag?.p ?? i / n } as CSSProperties}
              onPointerDown={(e) => {
                if (e.button !== 0 || !e.isPrimary || !enabled(effort)) {
                  return
                }
                e.currentTarget.focus()
                e.currentTarget.setPointerCapture(e.pointerId)
                setDrag(follow(e))
              }}
              onPointerMove={(e) => {
                if (drag?.pointer === e.pointerId) {
                  setDrag(follow(e))
                }
              }}
              onLostPointerCapture={() => setDrag(null)}
              onPointerUp={(e) => {
                if (drag?.pointer === e.pointerId) {
                  setDrag(null)
                  write(effort, levels[follow(e).index]?.value)
                }
              }}
              onKeyDown={(e) => {
                if (drag) {
                  return
                }
                const next = (
                  {
                    ArrowRight: i + 1,
                    ArrowUp: i + 1,
                    ArrowLeft: i - 1,
                    ArrowDown: i - 1,
                    Home: 0,
                    End: levels.length - 1
                  } as Record<string, number>
                )[e.key]
                if (next !== undefined) {
                  e.preventDefault()
                  e.stopPropagation()
                  write(effort, levels[next]?.value)
                }
              }}
            >
              <div className="osp-halo" />
              <div className="osp-band">
                <div key={index} className="osp-fill" />
                <Dust speed={name} />
                <div className="osp-marks">
                  {levels.map((l, k) => (
                    <i
                      key={l.value}
                      className={k < i ? 'on' : ''}
                      style={{ '--m': `calc(12px + (100% - 24px) * ${k / n})` } as CSSProperties}
                    />
                  ))}
                </div>
              </div>
              <div key={i} className="osp-knob" />
            </div>
            <div className={many ? 'osp-ticks' : 'osp-labels'}>
              {levels.map((l, k) => (
                <button
                  key={l.value}
                  type="button"
                  tabIndex={-1}
                  aria-label={label(l)}
                  title={[label(l), l.description].filter(Boolean).join(' · ')}
                  disabled={!enabled(effort)}
                  className={
                    k === (drag?.index ?? index)
                      ? k === n
                        ? 'cur osp-bloom'
                        : 'cur'
                      : k < i
                        ? 'lit'
                        : ''
                  }
                  style={{ '--k': k } as CSSProperties}
                  onClick={() => write(effort, l.value)}
                >
                  {many ? null : label(l)}
                </button>
              ))}
            </div>
          </>
        )}
        {tiers.length > 0 && (
          <div
            className={`osp-speedseg ${name === 'ultrafast' ? 'osp-ignite' : ''}`}
            role="radiogroup"
            aria-label={say('speed')}
            style={{ '--n': tiers.length, '--i': speedIndex } as CSSProperties}
          >
            {speedIndex !== -1 && <span className="osp-plate" aria-hidden />}
            {tiers.map((l, k) => (
              <button
                key={l.value}
                type="button"
                role="radio"
                data-speed={speedName(l.value)}
                aria-checked={k === speedIndex}
                aria-disabled={!enabled(speed)}
                tabIndex={k === Math.max(0, speedIndex) ? 0 : -1}
                onClick={() => write(speed, speed?.kind.type === 'boolean' ? k === 1 : l.value)}
                onKeyDown={(event) => {
                  const delta = ['ArrowRight', 'ArrowDown'].includes(event.key)
                    ? 1
                    : ['ArrowLeft', 'ArrowUp'].includes(event.key)
                      ? -1
                      : 0
                  if (!delta || !enabled(speed)) {
                    return
                  }
                  event.preventDefault()
                  event.stopPropagation()
                  const button =
                    event.currentTarget.parentElement?.querySelectorAll('button')[
                      (k + delta + tiers.length) % tiers.length
                    ]
                  button?.focus()
                  button?.click()
                }}
              >
                <Bolt speed={speedName(l.value)} />
                <span>{l.label}</span>
              </button>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
