// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import {
  getDefaultSettings,
  getDefaultVoiceSettings
} from '../../../../../shared/orca-profiles/constants'
import { setSourceControlActionDefault } from '../../../../../shared/source-control/ai/recipes/source-control-ai-actions'
import { normalizeSourceControlAiSettings } from '../../../../../shared/source-control/ai/settings/source-control-ai-settings'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { useAppStore } from '@/store'
import { TooltipProvider } from '@/components/ui/tooltip'
import { VoiceCleanupSettings } from './VoiceCleanupSettings'

afterEach(cleanup)

function renderCleanup(
  agentId: TuiAgent | 'custom' | undefined,
  aiCleanup: boolean,
  sharedAgentId?: TuiAgent | 'custom'
) {
  const base = getDefaultSettings('/tmp/fixture-home')
  const source = normalizeSourceControlAiSettings(base.sourceControlAi, base.commitMessageAi)
  const voice = {
    ...getDefaultVoiceSettings(),
    aiCleanup,
    aiCleanupConsentAgent: agentId ?? sharedAgentId
  }
  const settings = {
    ...base,
    voice,
    sourceControlAi: {
      ...source,
      ...(sharedAgentId ? { agentId: sharedAgentId } : {}),
      customAgentCommand: 'my-tool {prompt}',
      actions: agentId
        ? setSourceControlActionDefault(source.actions, 'dictationCleanup', { agentId })
        : source.actions
    }
  }
  useAppStore.setState({ settings })
  const onUpdateVoiceSettings = vi.fn()
  const writeSourceControlAiSettings = vi.fn(async () => {})
  render(
    <TooltipProvider>
      <VoiceCleanupSettings
        settings={settings}
        voiceSettings={voice}
        onUpdateVoiceSettings={onUpdateVoiceSettings}
        writeSourceControlAiSettings={writeSourceControlAiSettings}
      />
    </TooltipProvider>
  )
  return { onUpdateVoiceSettings, writeSourceControlAiSettings }
}

it.each([
  ['custom', 'Custom command'],
  ['opencode', 'OpenCode']
] as const)('shows a saved %s as unavailable and will not turn it on', (agentId, label) => {
  const calls = renderCleanup(agentId, false)
  expect(screen.getByText(`${label} · Unavailable`)).toBeTruthy()
  expect(screen.getByText(new RegExp(`${label} cannot run`))).toBeTruthy()
  expect(screen.queryByDisplayValue('my-tool {prompt}')).toBeNull()
  fireEvent.click(screen.getByRole('switch', { name: 'AI cleanup' }))
  expect(calls.onUpdateVoiceSettings).not.toHaveBeenCalled()
  // Reading an old choice never rewrites it.
  expect(calls.writeSourceControlAiSettings).not.toHaveBeenCalled()
})

it('shows cleanup saved on with a removed agent as off, since it no longer runs', () => {
  const calls = renderCleanup('opencode', true)
  const toggle = screen.getByRole('switch', { name: 'AI cleanup' })
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  fireEvent.click(toggle)
  expect(calls.onUpdateVoiceSettings).not.toHaveBeenCalled()
  expect(calls.writeSourceControlAiSettings).not.toHaveBeenCalled()
})

it('lets cleanup saved on with a supported agent be turned off', () => {
  const calls = renderCleanup('claude', true)
  fireEvent.click(screen.getByRole('switch', { name: 'AI cleanup' }))
  expect(calls.onUpdateVoiceSettings).toHaveBeenCalledWith({ aiCleanup: false })
})

// An unset cleanup agent follows Source Control AI's; consent saved for Custom command no longer counts.
it.each([
  ['inherited', undefined],
  ['explicit', 'custom']
] as const)('keeps consented Custom command cleanup off when %s', (_case, agentId) => {
  const calls = renderCleanup(agentId, true, 'custom')
  const saved = structuredClone(useAppStore.getState().settings)
  expect(screen.getByText('Custom command · Unavailable')).toBeTruthy()
  expect(screen.queryByText('Correction word')).toBeNull()
  const toggle = screen.getByRole('switch', { name: 'AI cleanup' })
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  fireEvent.click(toggle)
  expect(calls.onUpdateVoiceSettings).not.toHaveBeenCalled()
  expect(calls.writeSourceControlAiSettings).not.toHaveBeenCalled()
  expect(useAppStore.getState().settings).toEqual(saved)
})

it('keeps consented cleanup on when it inherits a supported agent', () => {
  const calls = renderCleanup(undefined, true, 'claude')
  const toggle = screen.getByRole('switch', { name: 'AI cleanup' })
  expect(toggle.getAttribute('aria-checked')).toBe('true')
  expect(screen.getByText('Correction word')).toBeTruthy()
  fireEvent.click(toggle)
  expect(calls.onUpdateVoiceSettings).toHaveBeenCalledWith({ aiCleanup: false })
})
