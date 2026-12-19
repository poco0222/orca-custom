import { Dust, Bolt, glassStyle } from './NativeChatGlassIcons'
import {
  NativeChatGlassTarget,
  selectedTier,
  focusSlider,
  type TargetOptions
} from './NativeChatGlassTarget'
import type { NativeChatHarnessSwitchControl } from '../structured/use-native-chat-harness-switch'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { useTranslate } from '@/i18n/use-translate'
import { Toggle } from '@/components/ui/toggle'
import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Button } from '@/components/ui/button'
import type {
  SessionOptionDescriptor,
  SessionOptionValue,
  SessionOptionSelectChoice
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import {
  nativeChatSessionChoiceLabel,
  nativeChatSessionOptionDisabledReason
} from '../../../../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import { sayNativeChatSessionOptionTranslated as say } from './native-chat-session-option-labels-text'
import {
  effortSliderLevels,
  effortLevelUnderUltracode,
  ULTRACODE_EFFORT,
  ARGUMENTS_EFFORT
} from './native-chat-effort-levels'
import { useNativeChatPickerFocusReturn } from '../../../composer/focus/native-chat-picker-focus-return'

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
  useUiLanguageRevision()
  const t = useTranslate()
  const label = (choice: SessionOptionSelectChoice) =>
    nativeChatSessionChoiceLabel(choice, say, 'effort')
  const speedText = (value: string, fallback: string) => {
    const speed = speedName(value)
    if (speed === 'standard' || speed === 'fast') {
      return say(speed)
    }
    if (speed === 'ultrafast') {
      return t('components.native-chat.composer.optionValue.ultrafast', 'Ultrafast')
    }
    return fallback
  }
  const { triggerRef, notePick, onInteractOutside, onCloseAutoFocus } =
    useNativeChatPickerFocusReturn(focusComposer)
  const [drag, setDrag] = useState<{ index: number; p: number; pointer: number } | null>(null)
  const [picked, setPicked] = useState<TargetOptions | null>(null)
  const pending = target?.pickedTargetSelection?.options ?? target?.pendingSwitch
  const selection = JSON.stringify(pending)
  const [cached, cache] = useState<{
    selection: string | undefined
    options: readonly SessionOptionDescriptor[]
  }>()
  const options = target
    ? (picked?.options ?? (cached && cached.selection === selection ? cached.options : []))
    : live
  const effort = options.find((o) => o.id === 'effort' && !o.action)
  const speed =
    options.find((o) => o.id === 'serviceTier' && !o.action) ??
    options.find((o) => o.id === 'fastMode' && !o.action)
  const choices = effort?.kind.type === 'select' ? effort.kind.choices : []
  const { stops: levels, ultracode } = effortSliderLevels(choices)
  const reason = nativeChatSessionOptionDisabledReason(effort?.disabledReason, say)
  const speedReason = nativeChatSessionOptionDisabledReason(speed?.disabledReason, say)
  const tiers =
    speed?.kind.type === 'select'
      ? speed.kind.choices
      : speed
        ? [
            { value: 'default', label: say('standard') },
            { value: 'priority', label: say('fast') }
          ]
        : []
  const current =
    pending?.effort ?? (effort?.valueSource === 'unknown' ? undefined : effort?.kind.currentValue)
  const ultra = current === ULTRACODE_EFFORT
  const [remembered, remember] = useState<string>()
  if (typeof current === 'string' && !ultra && current !== remembered) {
    remember(current)
  }
  const underlying = effortLevelUnderUltracode(levels, remembered)
  const index = levels.findIndex((l) => l.value === (ultra ? underlying : current))
  const tier = selectedTier(speed, target)
  const speedIndex = tiers.findIndex((l) => l.value === tier)
  const name = speedName(tier ?? 'default')
  const n = Math.max(1, levels.length - 1)
  const i = Math.min(Math.max(0, levels.length - 1), drag?.index ?? Math.max(index, 0))
  const many = levels.length > 5 || (levels.length > 3 && levels.some((l) => label(l).length > 10))
  const enabled = (row?: SessionOptionDescriptor) =>
    row?.settable &&
    row.kind.currentValue !== ARGUMENTS_EFFORT &&
    (!target || (picked && !picked.loading)) &&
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
      notePick()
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
  const level =
    typeof current === 'string'
      ? label(choices.find((l) => l.value === current) ?? { value: current, label: current })
      : (reason ??
        (target || (levels.length && effort?.valueSource === 'unknown')
          ? t('agentPicker.effortDefault', 'Default')
          : say('notSet')))
  const speedLabel = tier ? speedText(tier, tiers[speedIndex]?.label ?? tier) : say('notSet')
  const hasSpeed = tiers.length > 0 || Boolean(tier)
  const hasLevel = Boolean(effort || pending?.effort || (target && !hasSpeed))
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
          if (picked && !picked.loading) {
            cache({ selection, options: picked.options })
          }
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
          data-peak={index === n}
          data-tier={name}
          data-osp-role="effort"
          ref={triggerRef}
          aria-label={title}
          title={[title, reason, speedReason].filter(Boolean).join(' · ')}
          style={glassStyle({ '--ef': Math.max(index, 0) / n })}
        >
          <svg data-osp-part="star" width="13" height="13" viewBox="0 0 13 13" aria-hidden="true">
            <path d="M6.5 0.6 7.25 5.75 11.9 6.5 7.25 7.25 6.5 12.4 5.75 7.25 1.1 6.5 5.75 5.75Z" />
          </svg>
          {hasLevel && (
            <span data-osp-part="level-box">
              <span data-osp-part="level">{level}</span>
              {levels.map((l) => (
                <span key={l.value} aria-hidden>
                  {label(l)}
                </span>
              ))}
            </span>
          )}
          {hasSpeed && (
            <span data-osp-part="speed">
              {hasLevel && <span data-osp-part="separator">·</span>}
              <Bolt speed={name} />
              <span data-osp-part="speed-label">{speedLabel}</span>
            </span>
          )}
          <ChevronDown data-osp-part="chevron" size={11} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        sideOffset={10}
        collisionPadding={8}
        aria-label={title}
        onOpenAutoFocus={focusSlider}
        data-osp-panel="effort"
        data-many={many}
        style={glassStyle({ '--osp-n1': n })}
        onInteractOutside={onInteractOutside}
        onCloseAutoFocus={onCloseAutoFocus}
        onEscapeKeyDown={(event) => {
          if (drag) {
            event.preventDefault()
            setDrag(null)
          }
        }}
      >
        {target && <NativeChatGlassTarget target={target} publish={setPicked} />}
        {target && (!picked || picked.loading || (!levels.length && !tiers.length)) && (
          <div data-osp-part="heading">
            {!picked || picked.loading
              ? say('modelsLoading')
              : (reason ?? (effort ? level : say('noEffortLevels')))}
          </div>
        )}
        {reason && levels.length > 0 && <div data-osp-part="heading">{reason}</div>}
        {speedReason && <div data-osp-part="heading">{speedReason}</div>}
        {ultracode && (
          <Toggle
            variant="chip"
            size="xs"
            data-osp-part="ultracode"
            pressed={ultra}
            disabled={!enabled(effort) || (ultra && !underlying)}
            onPressedChange={(on) => write(effort, on ? ULTRACODE_EFFORT : underlying)}
          >
            {label(ultracode)}
          </Toggle>
        )}
        {!levels.length && effort && (!target || tiers.length > 0) && !ultracode && (
          <div data-osp-part="heading">{level}</div>
        )}
        {levels.length > 0 && (
          <>
            <div data-osp-part="heading">
              <span data-osp-part={many ? 'level-name' : undefined} data-peak={many && i === n}>
                {many || index === -1 ? (drag || ultra ? label(levels[i]) : level) : say('effort')}
              </span>
              <span data-osp-part="description" title={levels[i]?.description}>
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
              aria-valuetext={drag || ultra ? label(levels[i]) : level}
              aria-disabled={!enabled(effort)}
              data-dragging={Boolean(drag)}
              data-persistent={levels[i]?.value === 'persistent'}
              style={glassStyle({ '--osp-p': drag?.p ?? i / n })}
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
                const moves: Partial<Record<string, number>> = {
                  ArrowRight: i + 1,
                  ArrowUp: i + 1,
                  ArrowLeft: i - 1,
                  ArrowDown: i - 1,
                  Home: 0,
                  End: levels.length - 1
                }
                const next = moves[e.key]
                if (next !== undefined) {
                  e.preventDefault()
                  e.stopPropagation()
                  write(effort, levels[next]?.value)
                }
              }}
            >
              <div data-osp-part="halo" />
              <div data-osp-part="band">
                <div key={index} data-osp-part="fill" />
                <Dust speed={name} />
                <div data-osp-part="marks">
                  {levels.map((l, k) => (
                    <i
                      key={l.value}
                      data-lit={k < i}
                      style={glassStyle({ '--m': `calc(12px + (100% - 24px) * ${k / n})` })}
                    />
                  ))}
                </div>
              </div>
              <div key={i} data-osp-part="knob" />
            </div>
            <div data-stops={many ? 'ticks' : 'labels'}>
              {levels.map((l, k) => (
                <button
                  key={l.value}
                  type="button"
                  tabIndex={-1}
                  aria-label={label(l)}
                  title={[label(l), l.description].filter(Boolean).join(' · ')}
                  disabled={!enabled(effort)}
                  data-current={k === (drag?.index ?? index)}
                  data-peak={k === n && k === (drag?.index ?? index)}
                  data-lit={k < i}
                  style={glassStyle({ '--k': k })}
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
            data-tier={name}
            role="radiogroup"
            aria-label={say('speed')}
            style={glassStyle({ '--n': tiers.length, '--i': speedIndex })}
          >
            {speedIndex !== -1 && <span data-osp-part="plate" aria-hidden />}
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
                <span>{speedText(l.value, l.label)}</span>
              </button>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
