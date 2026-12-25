import { expect, it } from 'vitest'
import { workerDockTopMark, workerDockTopRow, type WorkerDockIdentity } from './worker-dock-groups'
import { workerDockChip, workerDockSummary } from './worker-dock-summary'

const ROWS = new Map()
const own = (kind: string): WorkerDockIdentity => ({ id: `own-${kind}`, kind, state: 'running' })
const resting = (id: string, commands: number): WorkerDockIdentity => ({
  id,
  state: 'idle',
  leftRunning: { commands }
})
const read = (rows: WorkerDockIdentity[]) => {
  // Listed in either order, the pill says the same.
  const [mark, again] = [rows, rows.toReversed()].map((listed) =>
    workerDockTopMark(workerDockTopRow(listed, ROWS), listed, ROWS)
  )
  expect(again).toBe(mark)
  const { commandsRunning } = workerDockSummary(rows, ROWS, (_key, fallback) => fallback)
  return [mark, commandsRunning]
}

it('lets a command speak for the monitors and workflows beside it', () => {
  expect(read([own('monitor'), own('command')])).toEqual(['command', 0])
  expect(read([own('workflow'), own('command')])).toEqual(['command', 0])
  expect(read([own('monitor'), resting('worker', 2)])).toEqual(['command', 2])
  expect(read([own('workflow'), own('command'), resting('worker', 2)])).toEqual(['command', 3])
  expect(read([own('monitor'), own('workflow')])).toEqual(['running', 0])
})

it('leads with an agent at work, or one that only monitors, over a command', () => {
  const working: WorkerDockIdentity = { id: 'busy', state: 'running' }
  expect(read([working, resting('worker', 2)])).toEqual(['running', 0])
  expect(read([own('agent'), own('monitor'), own('command')])).toEqual(['running', 0])
  expect(read([resting('watcher', 0), resting('worker', 2)])).toEqual(['running', 0])
  expect(read([resting('watcher', 0), own('monitor'), own('command')])).toEqual(['running', 0])
})

it('counts a resting agent as running while its monitor or workflow goes on, and nothing twice', () => {
  const words = (rows: WorkerDockIdentity[]) => {
    const t = (_key: string, fallback: string, values?: { count?: number }) =>
      fallback.replace('{{count}}', String(values?.count))
    const summary = workerDockSummary(rows, ROWS, t)
    const counts = { workers: rows.length, subagents: 0, commands: 0 }
    const { label, spoken } = workerDockChip(t, { summary, rows: counts, empty: null })
    return [summary.running, label, spoken]
  }
  const watcher = resting('watcher', 0)
  const rests: WorkerDockIdentity = { id: 'rests', state: 'idle' }
  const done: WorkerDockIdentity = { id: 'done', kind: 'agent', state: 'idle', finished: 'done' }
  const working: WorkerDockIdentity = { id: 'busy', state: 'running' }
  expect(words([watcher, rests])).toEqual([1, '1 running', '1 running'])
  expect(words([watcher, done])[0]).toBe(1)
  expect(words([watcher, resting('worker', 2)])).toEqual([1, '1 running', '1 running'])
  expect(words([watcher, working])).toEqual([2, '2 running', '2 running'])
  for (const other of [
    { id: 'asks', state: 'coordinator', waitsOn: 'coordinator' },
    { id: 'stopped', state: 'idle', cutShort: 'stopped' }
  ] satisfies WorkerDockIdentity[]) {
    expect(words([watcher, other])).toEqual([1, '1 running', '1 running'])
  }
  for (const other of [
    { id: 'waits', state: 'coordinator', waitsOn: 'person' },
    { id: 'failed', state: 'failed' }
  ] satisfies WorkerDockIdentity[]) {
    expect(words([watcher, other])[0]).toBe(1)
    expect(words([other])[0]).toBe(0)
  }
  expect(words([resting('worker', 1)])[0]).toBe(0)
})
