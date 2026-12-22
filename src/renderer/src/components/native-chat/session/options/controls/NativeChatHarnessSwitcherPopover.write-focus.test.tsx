// @vitest-environment happy-dom

import { useState } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { AgentPickerEntry } from '../../../../../../../shared/agent-launch/picker/agent-launch-picker'
import type {
  SessionOptionDescriptor,
  SessionOptionsSurface
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { TooltipProvider } from '../../../../ui/tooltip'
import type { NativeChatHarnessSwitchControl } from '../structured/use-native-chat-harness-switch'
import { NativeChatSessionOptionPickers } from './NativeChatSessionOptionPickers'

vi.mock(
  '../../../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch-release',
  () => ({ isAgentSessionProviderSwitchReleased: () => true })
)

afterEach(cleanup)

const opt = (
  id: string,
  kind: SessionOptionDescriptor['kind'],
  category?: SessionOptionDescriptor['category']
): SessionOptionDescriptor => ({
  id,
  category,
  label: id,
  transport: 'agent-session',
  settable: true,
  valueSource: 'reported',
  kind
})
const MODELS = ['Sonnet 5.5', 'Opus 5.5']
const efforts = ['low', 'medium', 'high', 'xhigh'].map((value) => ({ value, label: value }))
const liveOptions = (effort: string): SessionOptionDescriptor[] => [
  opt(
    'model',
    {
      type: 'select',
      currentValue: 'Sonnet 5.5',
      choices: MODELS.map((value) => ({ value, label: value }))
    },
    'model'
  ),
  opt('effort', { type: 'select', currentValue: effort, choices: efforts }, 'thought_level')
]
const LISTED: AgentPickerEntry['catalog'] = {
  origin: 'probe',
  fetchedAt: 1,
  models: MODELS.map((id) => ({
    id,
    label: id,
    isDefault: id === 'Sonnet 5.5',
    efforts,
    defaultEffort: 'low',
    declaredDefaultEffort: 'low'
  }))
}

const UNLISTED: AgentPickerEntry['catalog'] = { origin: 'unknown' }
const saved = async () => true

/** A running chat whose option writes, and host staged-target clear, wait for the test. */
function LiveWriteHarness({
  writes,
  onSet,
  agent = 'claude',
  // An unlisted catalog takes the running session's levels as its own.
  catalog = UNLISTED,
  options = liveOptions('low'),
  switchTo = saved,
  glass = false
}: {
  writes: (() => void)[]
  onSet: (id: string, value: unknown) => void
  agent?: 'claude' | 'codex'
  catalog?: AgentPickerEntry['catalog']
  options?: SessionOptionDescriptor[]
  switchTo?: NativeChatHarnessSwitchControl['switchTo']
  glass?: boolean
}) {
  const [snapshot, setSnapshot] = useState(options)
  const settle = (id: string, value: string) =>
    setSnapshot((current) =>
      current.map((row) =>
        row.id === id && row.kind.type === 'select'
          ? { ...row, kind: { ...row.kind, currentValue: value } }
          : row
      )
    )
  const surface: SessionOptionsSurface = {
    getSnapshot: () => snapshot,
    subscribe: () => () => {},
    setOption: async (id, value) => {
      onSet(id, value)
      await new Promise<void>((resolve) =>
        writes.push(() => {
          settle(id, String(value))
          if (id === 'model') {
            settle('effort', 'medium')
          }
          resolve()
        })
      )
      return { ok: true, snapshot }
    },
    invokeAction: async () => ({ ok: true, snapshot })
  }
  return (
    <TooltipProvider>
      <NativeChatSessionOptionPickers
        glass={glass}
        surface={surface}
        snapshot={snapshot}
        isWorking={false}
        defaultOpen={!glass}
        harnessSwitch={{
          activeAgent: agent,
          selectedAgent: agent,
          targetSelection: { agent },
          pendingSwitch: null,
          switching: false,
          switchTo,
          entries: [
            {
              agent,
              label: agent,
              rows: [],
              surfaces: ['chat'],
              defaultSurface: 'chat',
              terminal: {},
              structured: {},
              catalog,
              catalogRead: 'settled'
            }
          ]
        }}
      />
    </TooltipProvider>
  )
}

const slider = () => screen.getByRole('slider', { name: 'Effort' })
const row = (name: string) => screen.getByRole('option', { name })

it('holds a model pick during an effort write and still writes the next effort step', async () => {
  const writes: (() => void)[] = []
  const onSet = vi.fn()
  render(<LiveWriteHarness writes={writes} onSet={onSet} />)
  act(() => slider().focus())
  await act(async () => fireEvent.keyDown(slider(), { key: 'ArrowRight' }))
  expect(document.activeElement).toBe(slider())
  expect(row('Opus 5.5').getAttribute('aria-disabled')).toBe('false')
  await act(async () => fireEvent.click(row('Opus 5.5')))
  await act(async () => fireEvent.keyDown(slider(), { key: 'ArrowRight' }))
  expect(row('Sonnet 5.5').getAttribute('aria-current')).toBe('true')
  expect(onSet.mock.calls).toEqual([['effort', 'medium']])
  await act(async () => writes.shift()?.())
  await act(async () => fireEvent.keyDown(slider(), { key: 'ArrowRight' }))
  expect(onSet.mock.calls).toEqual([
    ['effort', 'medium'],
    ['effort', 'high']
  ])
})

it('keeps the chat effort while a model switch applies, then steps from the reported one', async () => {
  const writes: (() => void)[] = []
  const onSet = vi.fn()
  render(
    <LiveWriteHarness
      writes={writes}
      onSet={onSet}
      catalog={LISTED}
      options={liveOptions('xhigh')}
      // The host never answers the clear, so only an immediate write can pass.
      switchTo={() => new Promise(() => {})}
    />
  )
  await act(async () => fireEvent.click(row('Opus 5.5')))
  expect(onSet.mock.calls[0]).toEqual(['model', 'Opus 5.5'])
  expect(slider().getAttribute('aria-valuetext')).toBe('Extra high')
  await act(async () => writes.splice(0).forEach((settle) => settle()))
  expect(slider().getAttribute('aria-valuetext')).toBe('Medium')
  await act(async () => fireEvent.keyDown(slider(), { key: 'ArrowRight' }))
  expect(onSet).toHaveBeenLastCalledWith('effort', 'high')
})

it.each([false, true])(
  'writes a listed Codex effort when the session reports only its saved one (glass %s)',
  async (glass) => {
    const writes: (() => void)[] = []
    const onSet = vi.fn()
    const savedEffort: SessionOptionDescriptor = {
      ...opt(
        'effort',
        { type: 'select', currentValue: 'low', choices: efforts.slice(0, 1) },
        'thought_level'
      ),
      settable: false
    }
    render(
      <LiveWriteHarness
        {...{ writes, onSet, glass }}
        agent="codex"
        catalog={LISTED}
        options={[...liveOptions('low').filter((option) => option.id === 'model'), savedEffort]}
      />
    )
    if (glass) {
      await act(async () => fireEvent.click(screen.getByRole('button', { name: /^Effort/ })))
    }
    await act(async () => fireEvent.keyDown(slider(), { key: 'ArrowRight' }))
    expect(onSet.mock.calls).toEqual([['effort', 'medium']])
    await act(async () => fireEvent.keyDown(slider(), { key: 'ArrowRight' }))
    expect(onSet).toHaveBeenCalledTimes(1)
    await act(async () => writes.shift()?.())
    await act(async () => fireEvent.keyDown(slider(), { key: 'ArrowRight' }))
    expect(onSet).toHaveBeenLastCalledWith('effort', 'high')
  }
)
