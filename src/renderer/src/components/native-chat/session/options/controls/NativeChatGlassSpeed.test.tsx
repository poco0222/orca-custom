// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  SessionOptionDescriptor,
  SessionOptionsSurface,
  SessionOptionValueSource
} from '../../../../../../../shared/native-chat/input/native-chat-session-options'
import { NativeChatSessionOptionPickers } from './NativeChatSessionOptionPickers'
import { selectedTier } from './NativeChatGlassTarget'
import { NativeChatPaneLifetime } from '../../../pane/ownership/native-chat-pane-lifetime'
import { TooltipProvider } from '../../../../ui/tooltip'
import type { NativeChatHarnessSwitchControl } from '../structured/use-native-chat-harness-switch'

vi.mock(
  '../../../../../../../shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch-release',
  () => ({ isAgentSessionProviderSwitchReleased: () => true })
)

afterEach(cleanup)

const TIERS = [
  { value: 'default', label: 'Standard' },
  { value: 'priority', label: 'Fast' }
]

function model(valueSource: SessionOptionValueSource): SessionOptionDescriptor {
  return {
    id: 'model',
    category: 'model',
    label: 'Model',
    transport: 'agent-session',
    settable: true,
    valueSource,
    kind: {
      type: 'select',
      currentValue: valueSource === 'unknown' ? undefined : 'gpt-5',
      choices: [{ value: 'gpt-5', label: 'gpt-5' }]
    }
  }
}

function tier(
  valueSource: SessionOptionValueSource,
  currentValue?: string
): SessionOptionDescriptor {
  return {
    id: 'serviceTier',
    category: 'model_config',
    label: 'Speed',
    transport: 'agent-session',
    settable: true,
    valueSource,
    kind: { type: 'select', currentValue, choices: TIERS }
  }
}

const codexSwitch: NativeChatHarnessSwitchControl = {
  activeAgent: 'codex',
  selectedAgent: 'codex',
  pendingSwitch: null,
  switching: false,
  switchTo: async () => true
}

// Real composer path: Pickers sorts the snapshot (dropping the model row) and mounts the glass effort pill.
function renderLiveCodex(snapshot: SessionOptionDescriptor[]) {
  const surface: SessionOptionsSurface = {
    getSnapshot: () => snapshot,
    subscribe: () => () => {},
    setOption: async () => ({ ok: true, snapshot }),
    invokeAction: async () => ({ ok: true, snapshot })
  }
  const view = render(
    <TooltipProvider>
      <NativeChatPaneLifetime isVisible shown conversationKey="chat-speed">
        <NativeChatSessionOptionPickers
          glass
          agent="codex"
          surface={surface}
          snapshot={snapshot}
          isWorking={false}
          harnessSwitch={codexSwitch}
        />
      </NativeChatPaneLifetime>
    </TooltipProvider>
  )
  const pill = view.container.querySelector<HTMLElement>('[data-osp-role="effort"]')
  expect(pill).not.toBeNull()
  return pill!
}

async function checkedSpeed(pill: HTMLElement) {
  await act(async () => {
    fireEvent.click(pill)
  })
  const group = document.querySelector('[role="radiogroup"]')
  expect(group).not.toBeNull()
  return [...group!.querySelectorAll('[role="radio"][aria-checked="true"]')].map((radio) =>
    radio.getAttribute('data-speed')
  )
}

describe('glass speed on a live Codex session without a target', () => {
  it('shows and highlights Standard for an unreported tier under the agent default model', async () => {
    const pill = renderLiveCodex([model('default'), tier('unknown')])
    expect(pill.getAttribute('data-tier')).toBe('standard')
    expect(pill.querySelector('[data-osp-part="speed-label"]')?.textContent).toBe('Standard')
    expect(await checkedSpeed(pill)).toEqual(['standard'])
  })

  it.each(['reported', 'applied', 'dispatched', 'unknown'] as const)(
    'leaves an unreported tier unset when the model source is %s',
    async (source) => {
      const pill = renderLiveCodex([model(source), tier('unknown')])
      expect(pill.querySelector('[data-osp-part="speed-label"]')?.textContent).toBe('Not set')
      expect(await checkedSpeed(pill)).toEqual([])
    }
  )

  it('keeps an explicit Fast tier under the agent default model', async () => {
    const pill = renderLiveCodex([model('default'), tier('reported', 'priority')])
    expect(pill.getAttribute('data-tier')).toBe('fast')
    expect(await checkedSpeed(pill)).toEqual(['fast'])
  })
})

describe('selectedTier', () => {
  const unknownTier = tier('unknown')

  it('reads Standard only for an unset select serviceTier under a default model without a target', () => {
    expect(selectedTier(unknownTier, undefined, 'default')).toBe('default')
    expect(selectedTier(unknownTier, undefined, 'reported')).toBeUndefined()
    expect(selectedTier(unknownTier, undefined, 'unknown')).toBeUndefined()
    expect(selectedTier(unknownTier)).toBeUndefined()
    expect(selectedTier(tier('unknown', 'priority'), undefined, 'default')).toBeUndefined()
    expect(
      selectedTier(
        { ...unknownTier, id: 'fastMode', kind: { type: 'boolean', currentValue: false } },
        undefined,
        'default'
      )
    ).toBeUndefined()
  })

  it('does not infer from the live model once a switch target describes another agent', () => {
    const target: NativeChatHarnessSwitchControl = {
      ...codexSwitch,
      pickedTargetSelection: { agent: 'codex', options: { model: 'gpt-5' } }
    }
    expect(selectedTier(unknownTier, target, 'default')).toBeUndefined()
  })

  it('prefers a pending pick over the inference', () => {
    const fast: NativeChatHarnessSwitchControl = {
      ...codexSwitch,
      pickedTargetSelection: { agent: 'codex', options: { serviceTier: 'priority' } }
    }
    expect(selectedTier(unknownTier, fast, 'default')).toBe('priority')
    const fastMode: NativeChatHarnessSwitchControl = {
      ...codexSwitch,
      pendingSwitch: { agent: 'codex', fastMode: 'true' }
    }
    expect(selectedTier(unknownTier, fastMode, 'default')).toBe('priority')
  })
})
