import { beforeEach, expect, it, vi } from 'vitest'
import type { AgentHookTarget } from '../../../shared/agent-hook-listener/configuration/agent-hook-types'
import {
  applyAgentStatusHooksEnabled,
  getManagedAgentHookStatuses,
  installManagedAgentHooks,
  removeManagedAgentHooks
} from './managed-agent-hook-controls'

const { entries, probed, refreshed, inspected } = vi.hoisted(() => ({
  entries: new Map<string, string>(),
  probed: new Set<string>(),
  refreshed: new Set<string>(),
  inspected: new Set<string>()
}))

vi.mock('./local-agent-cli-presence', () => ({
  detectLocalManagedAgentCliPresence: async (targets: { agent: AgentHookTarget }[]) =>
    Object.fromEntries(
      targets.map(({ agent }) => {
        probed.add(agent)
        return [agent, { state: 'found' }]
      })
    )
}))

vi.mock(import('./managed-agent-hook-registry'), async (original) => {
  const registry = await original()
  const status = (agent: AgentHookTarget) => ({
    agent,
    managedHooksPresent: entries.has(agent),
    configPath: 'synthetic',
    state: 'installed' as const,
    detail: null
  })
  return {
    MANAGED_AGENT_HOOK_SCRIPT_REFRESHERS: registry.MANAGED_AGENT_HOOK_SCRIPT_REFRESHERS.map(
      ([agent]) =>
        [
          agent,
          async () => {
            refreshed.add(agent)
          }
        ] as const
    ),
    MANAGED_AGENT_HOOK_INSTALLERS: registry.MANAGED_AGENT_HOOK_INSTALLERS.map(
      ([agent]) =>
        [
          agent,
          () => {
            entries.set(agent, 'installed')
            return status(agent)
          }
        ] as const
    ),
    MANAGED_AGENT_HOOK_REMOVERS: registry.MANAGED_AGENT_HOOK_REMOVERS.map(
      ([agent]) =>
        [
          agent,
          () => {
            entries.delete(agent)
            return status(agent)
          }
        ] as const
    ),
    MANAGED_AGENT_HOOK_STATUS_READERS: registry.MANAGED_AGENT_HOOK_STATUS_READERS.map(
      ([agent]) =>
        [
          agent,
          () => {
            inspected.add(agent)
            return status(agent)
          }
        ] as const
    )
  }
})

const active = new Set(['claude', 'codex', 'gemini', 'antigravity', 'grok', 'dsh'])

beforeEach(() => {
  entries.clear()
  entries.set('hermes', 'existing')
  probed.clear()
  refreshed.clear()
  inspected.clear()
})

it('limits startup refresh, CLI discovery, installation and status reads to supported agents', async () => {
  await installManagedAgentHooks()
  await getManagedAgentHookStatuses()
  expect(refreshed).toEqual(active)
  expect(probed).toEqual(active)
  expect(inspected).toEqual(active)
  expect(entries.get('hermes')).toBe('existing')
  expect(new Set([...entries.keys()].filter((agent) => agent !== 'hermes'))).toEqual(active)
})

it('keeps retired entries through targeted repair, disabled-agent cleanup and global off, until explicit uninstall', async () => {
  entries.set('codex', 'existing')
  await applyAgentStatusHooksEnabled(
    true,
    { disabledTuiAgents: ['hermes', 'codex'] },
    { agents: ['hermes', 'cursor', 'codex', 'gemini'], userInitiated: true }
  )
  expect(probed).toEqual(new Set(['gemini']))
  expect(refreshed).toEqual(new Set(['codex', 'gemini']))
  expect(entries).toEqual(
    new Map([
      ['hermes', 'existing'],
      ['gemini', 'installed']
    ])
  )
  await applyAgentStatusHooksEnabled(false, null, { keepSharedEntries: true })
  expect(inspected).toEqual(active)
  expect(entries.get('gemini')).toBe('installed')
  await applyAgentStatusHooksEnabled(false)
  expect(entries).toEqual(new Map([['hermes', 'existing']]))
  await removeManagedAgentHooks({ agents: ['hermes'] })
  expect(entries.size).toBe(0)
})

it('does not turn a retired-only request into a global repair or removal', async () => {
  entries.set('grok', 'existing')
  const options = { agents: ['hermes'] as const, userInitiated: true }
  expect(await applyAgentStatusHooksEnabled(true, null, options)).toEqual([])
  expect(await applyAgentStatusHooksEnabled(false, null, options)).toEqual([])
  expect(entries.get('hermes')).toBe('existing')
  expect(entries.get('grok')).toBe('existing')
  expect(probed.size).toBe(0)
  expect(refreshed.size).toBe(0)
  await removeManagedAgentHooks()
  expect(entries.size).toBe(0)
})
