// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store/index'
import { TEST_REPO } from '@/store/repos/repo.test-fixture'
import { getDefaultSettings } from '../../../../../../shared/orca-profiles/constants'
import { SourceControlTextGenerationDialog } from './text-generation-dialog'

afterEach(cleanup)

function openDialog(agentId: 'kimi' | 'custom') {
  const settings = getDefaultSettings('/tmp/removed-agent')
  settings.sourceControlAi = {
    ...settings.sourceControlAi!,
    enabled: true,
    agentId,
    customAgentCommand: 'my-tool {prompt}',
    actions: { commitMessage: { commandInputTemplate: 'Mine: {basePrompt}', agentArgs: '--mine' } }
  }
  const repo = { ...TEST_REPO, sourceControlAi: undefined }
  useAppStore.setState({
    settings,
    repos: [repo],
    localDetectedAgentIdsByContext: { host: ['claude', 'codex'] }
  })
  const onGenerate = vi.fn()
  const onSaveDefaults = vi.fn().mockResolvedValue(undefined)
  render(
    <SourceControlTextGenerationDialog
      open
      actionId="commitMessage"
      title="Commit message"
      description="Configure this generation."
      generateLabel="Generate commit message"
      settings={settings}
      repo={repo}
      discoveryHostKey="host"
      onGenerate={onGenerate}
      onOpenChange={() => {}}
      onSaveDefaults={onSaveDefaults}
    />,
    { wrapper: TooltipProvider }
  )
  return { onGenerate, onSaveDefaults }
}

it.each([
  ['kimi', 'Kimi'],
  ['custom', 'Custom command']
] as const)('keeps a saved %s shown until another agent is picked', async (agentId, label) => {
  const { onGenerate } = openDialog(agentId)
  const generate = screen.getByRole<HTMLButtonElement>('button', {
    name: 'Generate commit message'
  })
  expect(screen.getByText(`${label} · Unavailable`)).toBeTruthy()
  expect(screen.getByText(new RegExp(`${label} cannot run`))).toBeTruthy()
  expect(generate.disabled).toBe(true)
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /^Save/ }).disabled).toBe(true)

  fireEvent.pointerDown(screen.getByText(`${label} · Unavailable`).closest('button')!, {
    button: 0,
    ctrlKey: false
  })
  const rows = await screen.findAllByRole('menuitem')
  expect(rows.some((row) => /Kimi|Custom command/.test(row.textContent ?? ''))).toBe(false)
  fireEvent.click(rows.find((row) => row.textContent?.startsWith('Claude'))!)

  expect(generate.disabled).toBe(false)
  fireEvent.click(generate)
  // The saved template and arguments carry over to the new agent.
  expect(onGenerate).toHaveBeenCalledWith(
    expect.objectContaining({
      agentId: 'claude',
      commandInputTemplate: 'Mine: {basePrompt}',
      agentArgs: '--mine'
    })
  )
})
