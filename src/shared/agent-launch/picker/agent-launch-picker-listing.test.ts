import { expect, it } from 'vitest'
import type { TuiAgent } from '../catalog/tui-agent'
import {
  agentInstallOfferCandidates,
  agentPickerOpeningAgent,
  isAgentMenuZeroReady,
  listAgentMenuRows,
  listAgentPickerEntries,
  listedAgentIds
} from './agent-launch-picker-listing'
import { agentPickerEntriesFromRows, type AgentPickerEntry } from './agent-launch-picker'
import { buildNewTabAgentMenuRows, type NewTabAgentMenuRow } from './agent-launch-picker-rows'

it('lists only agents the host can launch until a search names another', () => {
  const entry = (label: string, row: AgentPickerEntry['rows'][number]): AgentPickerEntry => ({
    agent: row.agent,
    label,
    rows: [row],
    surfaces: row.kind === 'chat-unavailable' ? [] : ['chat'],
    defaultSurface: 'chat',
    terminal: {},
    structured: {},
    catalog: { origin: 'unknown' }
  })
  const notInstalled = [
    entry('Dsh', { kind: 'chat', agent: 'dsh', setup: true }),
    entry('Grok', { kind: 'chat-unavailable', agent: 'grok', reason: 'not-installed' })
  ]
  const entries = [
    entry('Claude', { kind: 'chat', agent: 'claude' }),
    entry('Codex', { kind: 'cli', agent: 'codex' }),
    ...notInstalled
  ]
  const listed = (...args: Parameters<typeof listAgentPickerEntries>) =>
    listAgentPickerEntries(...args).map((row) => row.label)
  expect(listed(entries, '')).toEqual(['Claude', 'Codex'])
  expect(listed(entries, 'dsh')).toEqual(['Dsh'])
  // `kept` stays only when it has a launchable surface; an unlaunchable default is dropped.
  expect(listed(entries, ' ', ['dsh'])).toEqual(['Claude', 'Codex', 'Dsh'])
  expect(listed(entries, ' ', ['grok'])).toEqual(['Claude', 'Codex'])
  expect(listed(notInstalled, '')).toEqual(['Dsh', 'Grok'])
  // Every kept agent stays, as the pane shown and the agent running.
  expect(listed(entries, '', ['claude', 'dsh'])).toEqual(['Claude', 'Codex', 'Dsh'])

  // A ready form agent opens first; an unready one yields to `kept`, then to the first ready agent.
  expect(agentPickerOpeningAgent(entries, 'codex', 'dsh')).toBe('codex')
  expect(agentPickerOpeningAgent(entries, 'grok', 'dsh')).toBe('dsh')
  expect(agentPickerOpeningAgent(entries, 'grok')).toBe('claude')
  expect(agentPickerOpeningAgent(notInstalled, 'grok')).toBe('grok')
  expect(agentPickerOpeningAgent([], 'grok')).toBe('grok')
})

it('detects 0-ready settled menus and filters disabled install offer candidates', () => {
  expect(isAgentMenuZeroReady(undefined)).toBe(false)
  expect(isAgentMenuZeroReady({ state: 'loading' })).toBe(false)
  expect(isAgentMenuZeroReady({ state: 'settled', rows: [] })).toBe(true)
  expect(
    isAgentMenuZeroReady({
      state: 'settled',
      rows: [
        { kind: 'chat', agent: 'claude', setup: true },
        { kind: 'chat-unavailable', agent: 'codex', reason: 'not-installed' }
      ]
    })
  ).toBe(true)
  expect(
    isAgentMenuZeroReady({
      state: 'settled',
      rows: [],
      detection: { detectedIds: null, detectionFailed: true, needsServerUpdate: false }
    })
  ).toBe(false)
  expect(
    isAgentMenuZeroReady({
      state: 'settled',
      rows: [],
      detection: { detectedIds: [], detectionFailed: false, needsServerUpdate: true }
    })
  ).toBe(false)
  expect(
    isAgentMenuZeroReady({
      state: 'settled',
      rows: [{ kind: 'cli', agent: 'codex' }]
    })
  ).toBe(false)
  expect(agentInstallOfferCandidates(undefined)).toEqual(['claude', 'codex'])
  expect(agentInstallOfferCandidates(['claude'])).toEqual(['codex'])
  expect(agentInstallOfferCandidates(['claude', 'codex'])).toEqual([])
})

it('omits setup-only chats unsearched and agrees agent-for-agent with listAgentPickerEntries', () => {
  const installed: TuiAgent[] = ['claude', 'codex']
  const roster: TuiAgent[] = [
    'claude',
    'codex',
    'antigravity',
    'gemini',
    'kiro',
    'dsh',
    'qoder',
    'kilo'
  ]
  const rows = buildNewTabAgentMenuRows({
    settings: { agentDefaultSurface: 'chat', disabledTuiAgents: [] },
    detectedOnHost: installed,
    chatAgents: roster,
    chatProgram: (agent) => (installed.includes(agent) ? 'available' : 'installable'),
    hostChatAnswer: () => 'yes',
    offerAgentSetup: true,
    hostPlatform: 'linux'
  })
  const entries = agentPickerEntriesFromRows(
    rows,
    installed,
    () => ({ terminal: {}, structured: {} }),
    (agent) => agent,
    undefined
  )

  const listedRows = listAgentMenuRows(rows)
  const listedEntries = listAgentPickerEntries(entries, '')

  expect(listedRows.some((row) => row.kind === 'chat' && row.setup)).toBe(false)
  expect([...new Set(listedRows.map((row) => row.agent))]).toEqual(['claude', 'codex'])
  expect([...new Set(listedRows.map((row) => row.agent))]).toEqual(
    listedEntries.map((entry) => entry.agent)
  )

  // A typed query keeps setup rows; a host with nothing ready keeps all rows.
  expect(
    listAgentMenuRows(rows, 'ant').some(
      (row) => row.agent === 'antigravity' && row.kind === 'chat' && row.setup
    )
  ).toBe(true)
  const setupOnly: NewTabAgentMenuRow[] = [
    { kind: 'chat', agent: 'dsh', setup: true },
    { kind: 'chat-unavailable', agent: 'grok', reason: 'not-installed' }
  ]
  expect(listAgentMenuRows(setupOnly)).toEqual(setupOnly)

  // `kept` retains a launchable agent (setup chat) but drops an unlaunchable chat-unavailable one.
  const mixed: NewTabAgentMenuRow[] = [
    { kind: 'chat', agent: 'claude' },
    { kind: 'chat', agent: 'dsh', setup: true },
    { kind: 'chat-unavailable', agent: 'grok', reason: 'not-installed' }
  ]
  expect(listAgentMenuRows(mixed, '', 'dsh').map((row) => row.agent)).toEqual(['claude', 'dsh'])
  expect(listAgentMenuRows(mixed, '', 'grok').map((row) => row.agent)).toEqual(['claude'])
})

it('listedAgentIds returns enabled detected agents, is null-safe, keeps kept, and agrees with menu/picker listing', () => {
  const detected = ['codex', 'claude', 'gemini', 'unknown-agent']
  const disabled: TuiAgent[] = ['gemini']

  expect(listedAgentIds({ detected, disabled })).toEqual(['claude', 'codex'])
  expect(listedAgentIds({ detected: null, disabled })).toEqual([])
  expect(listedAgentIds({ detected: undefined, disabled })).toEqual([])
  expect(listedAgentIds({ detected: ['claude'], disabled: ['claude'], kept: 'claude' })).toEqual([
    'claude'
  ])
  expect(listedAgentIds({ detected: null, disabled, kept: 'dsh' })).toEqual(['dsh'])
  expect(listedAgentIds({ detected: ['claude'], disabled, kept: ['claude', 'gemini'] })).toEqual([
    'claude',
    'gemini'
  ])

  // Agrees with listAgentMenuRows and listAgentPickerEntries when CLI-installed agents are listed.
  const rows = buildNewTabAgentMenuRows({
    settings: { agentDefaultSurface: 'terminal', disabledTuiAgents: disabled },
    detectedOnHost: ['codex', 'claude', 'gemini'],
    chatAgents: ['claude', 'codex', 'antigravity', 'gemini'],
    chatProgram: (agent) => (agent === 'claude' || agent === 'codex' ? 'available' : 'installable'),
    hostChatAnswer: () => 'yes',
    offerAgentSetup: true,
    hostPlatform: 'linux'
  })
  const entries = agentPickerEntriesFromRows(
    rows,
    ['codex', 'claude', 'gemini'],
    () => ({ terminal: {}, structured: {} }),
    (agent) => agent,
    undefined
  )
  expect(listedAgentIds({ detected: ['cline'], kept: 'cline', order: ['cline'] })).toEqual([])
  const listed = listedAgentIds({ detected, disabled })
  expect(listed).toEqual([...new Set(listAgentMenuRows(rows).map((row) => row.agent))])
  expect(listed).toEqual(listAgentPickerEntries(entries, '').map((entry) => entry.agent))
})
