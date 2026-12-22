import { describe, expect, it, vi } from 'vitest'
import type { Automation } from '../../shared/automations/automation-definition'
import type { ConnectorRefResolver } from '../connector-cloud/connector-ref-resolution'
import {
  botPlaceMigrationOnHello,
  migrateBotAutomationPlaces
} from './bot-automation-ref-migration'

const REFS: Record<string, { ref: string; label: string; key?: string }> = {
  'place:acme/web': { ref: 'github:42:777', label: 'acme/web' },
  'subject:acme/web#8': { ref: 'github:42:777:8', label: 'acme/web#8' }
}

const resolver = () =>
  vi.fn<ConnectorRefResolver>(async (_bot, _source, role, input) => {
    const found = REFS[`${role}:${input}`]
    if (!found) {
      throw new Error('no match')
    }
    return found
  })

type Row = Pick<Automation, 'id' | 'on' | 'bot'>
// Only the fields the pass reads.
const automation = (fields: Row): Row => fields

function host(rows: Row[]) {
  const updates: { id: string; patch: unknown }[] = []
  return {
    updates,
    list: () => rows,
    update: async (
      id: string,
      patch: Pick<Automation, 'on' | 'bot'>,
      unchangedSince: Pick<Automation, 'on' | 'bot'>
    ) => {
      updates.push({ id, patch })
      expect(unchangedSince).toEqual({
        on: rows.find((entry) => entry.id === id)?.on,
        bot: rows.find((entry) => entry.id === id)?.bot
      })
      const row = rows.find((entry) => entry.id === id)
      Object.assign(row ?? {}, patch)
    }
  }
}

const bot = { botId: 'bot-1', runsIn: 'new' as const, resultsTo: 'chat' as const }
const github = {
  id: 'on-1',
  source: 'github' as const,
  event: 'pr_opened' as const,
  subject: 'acme/web#8'
}

describe('migrateBotAutomationPlaces', () => {
  it('does not resolve or rewrite legacy rules or destinations on startup', async () => {
    const rows = [
      automation({
        id: 'mixed',
        bot,
        on: [github, { id: 's', source: 'slack', event: 'mentioned', in: ['C0ENG'] }]
      }),
      automation({
        id: 'legacy',
        bot: { ...bot, resultsTo: { linearIssue: 'ENG-7' } },
        on: [github]
      })
    ]
    const before = structuredClone(rows)
    const store = host(rows)
    const resolve = resolver()
    expect(await migrateBotAutomationPlaces(store, resolve)).toBe(0)
    expect(resolve).not.toHaveBeenCalled()
    expect(rows).toEqual(before)
    expect(store.updates).toEqual([])
  })

  it('migrates GitHub once and preserves webhooks and unresolved places', async () => {
    const hook = { id: 'hook-1', source: 'webhook' as const, event: 'call' as const, rev: 1 }
    const rows = [
      automation({ id: 'auto-1', bot, on: [{ ...github, in: ['acme/web', 'acme/gone'] }, hook] })
    ]
    const store = host(rows)
    const resolve = resolver()
    expect(await migrateBotAutomationPlaces(store, resolve)).toBe(1)
    expect(await migrateBotAutomationPlaces(store, resolve)).toBe(0)
    expect(store.updates).toHaveLength(1)
    expect(rows[0]?.on).toEqual([
      {
        ...github,
        in: ['acme/gone', 'github:42:777'],
        subject: 'github:42:777:8',
        names: { 'github:42:777': 'acme/web', 'github:42:777:8': 'acme/web#8' }
      },
      hook
    ])
  })

  it('leaves an automation edited while it waited on the cloud for the next launch', async () => {
    const rows = [
      automation({
        id: 'auto-1',
        bot,
        on: [{ id: 'on-1', source: 'github', event: 'assigned', in: ['acme/web'] }]
      })
    ]
    const store = host(rows)
    const edited = {
      id: 'on-1',
      source: 'github' as const,
      event: 'assigned' as const,
      in: ['acme/ops']
    }
    const resolve = vi.fn<ConnectorRefResolver>(async (_bot, _source, role, input) => {
      // Someone edits the rule while the pass waits on its lookup.
      rows[0] = { ...rows[0]!, on: [edited] }
      return REFS[`${role}:${input}`] ?? { ref: input, label: input }
    })
    await expect(migrateBotAutomationPlaces(store, resolve)).resolves.toBe(0)
    expect(store.updates).toEqual([])
    expect(rows[0]?.on).toEqual([edited])
  })

  it('runs once a launch, and only once the cloud takes refs', async () => {
    const store = host([automation({ id: 'auto-1', bot, on: [github] })])
    let resolve: ConnectorRefResolver | null = null
    const onHello = botPlaceMigrationOnHello(store, () => resolve)
    onHello()
    resolve = resolver()
    onHello()
    onHello()
    await vi.waitFor(() => expect(store.updates).toHaveLength(1))
  })
})
