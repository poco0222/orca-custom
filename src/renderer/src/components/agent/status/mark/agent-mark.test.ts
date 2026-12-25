import { expect, it } from 'vitest'
import type { AgentChildWorkView } from '../../../../../../shared/agent-status/child-work/agent-status-child-work-view'
import {
  agentMarkFor,
  commandsLeftRunning,
  coordinatorSenderMark,
  leadingAgentMark,
  sessionWorkerMark,
  workerSenderMark
} from './agent-mark'

const child = (
  kind: AgentChildWorkView['kind'],
  patch: Partial<AgentChildWorkView> = {}
): AgentChildWorkView => ({
  id: kind,
  kind,
  state: 'working',
  membership: 'live',
  firstObservedAt: 0,
  observedAt: 0,
  stoppable: false,
  invocation: { invocationId: kind, generation: 1 },
  ...patch
})
const SETTLED = { membership: 'settled', state: 'done' } as const

it('calls leftovers a command while one runs, whatever watches beside it', () => {
  expect(agentMarkFor('monitoring', { children: [child('command')] })).toBe('command')
  expect(agentMarkFor('monitoring', { children: [child('command'), child('agent')] })).toBe(
    'running'
  )
  for (const kind of ['monitor', 'workflow', 'unknown'] as const) {
    expect(agentMarkFor('monitoring', { children: [child(kind)] })).toBe('running')
    expect(agentMarkFor('monitoring', { children: [child(kind), child('command')] })).toBe(
      'command'
    )
    expect(agentMarkFor('monitoring', { children: [child(kind), child('command', SETTLED)] })).toBe(
      'running'
    )
  }
  expect(agentMarkFor('monitoring', { children: [child('command', SETTLED)] })).toBe('running')
  // An older host lists nothing, which proves no command.
  expect(agentMarkFor('monitoring')).toBe('running')
  expect(agentMarkFor('working', { children: [child('command')] })).toBe('running')
})

it('counts the commands an agent left, and none while an agent of its own works', () => {
  const mixed = [child('monitor'), child('command'), child('workflow'), child('command')]
  expect(commandsLeftRunning(mixed)).toBe(2)
  expect(commandsLeftRunning([...mixed, child('agent')])).toBe(0)
  // A subagent that rests or is gone runs nothing.
  expect(commandsLeftRunning([...mixed, child('agent', { state: 'idle' })])).toBe(2)
  expect(commandsLeftRunning([...mixed, child('agent', SETTLED)])).toBe(2)
  expect(commandsLeftRunning(undefined)).toBe(0)
})

it('tells a finished task from a turn that merely ended', () => {
  const done = (dispatchStatus?: 'dispatched' | 'completed' | 'failed') =>
    agentMarkFor('done', { orchestration: { taskId: 't', dispatchId: 'd', dispatchStatus } })
  expect(agentMarkFor('done')).toBe('done')
  expect(done()).toBe('done')
  expect(done('completed')).toBe('done')
  expect(done('dispatched')).toBe('idle')
  expect(done('failed')).toBe('failed')
  expect(agentMarkFor('done', { sessionBoundary: true })).toBe('idle')
})

it('asks for a question put to the coordinator, not for guidance the worker has yet to read', () => {
  const working = (category: 'input' | 'approval' | 'guidance') =>
    agentMarkFor('working', {
      orchestration: {
        taskId: 't',
        dispatchId: 'd',
        attention: { categories: [category], requiresAction: true }
      }
    })
  expect(working('input')).toBe('question')
  expect(working('approval')).toBe('question')
  expect(working('guidance')).toBe('running')
})

it('leaves states nobody can vouch for to their own signs', () => {
  expect(agentMarkFor('unverifiable')).toBeNull()
  expect(agentMarkFor('unconfirmed')).toBeNull()
  expect(sessionWorkerMark({ state: 'unverifiable' }, 0)).toBeNull()
  expect(sessionWorkerMark({ state: 'working', activity: 'unknown' }, 0)).toBeNull()
})

it('reads a worker record', () => {
  // The host's wait names a monitor or a workflow just as it names a command.
  const wait = { since: 1, commands: ['Watch the build log'] }
  const waiting = { state: 'working', activity: 'done', backgroundWait: wait } as const
  expect(sessionWorkerMark(waiting, 1)).toBe('command')
  expect(sessionWorkerMark(waiting, 0)).toBe('running')
  expect(sessionWorkerMark({ state: 'working', activity: 'done' }, 0)).toBe('idle')
  expect(
    sessionWorkerMark({ state: 'working', activity: 'working', pendingQuestion: true }, 0)
  ).toBe('question')
  expect(sessionWorkerMark({ state: 'stopped' }, 0)).toBe('stopped')
  expect(sessionWorkerMark({ state: 'completed' }, 0)).toBe('done')
})

it('reads how a resting worker came to rest from its live state', () => {
  const resting = { state: 'working', activity: 'done' } as const
  expect(workerSenderMark(resting, 'interrupted', 0).mark).toBe('stopped')
  expect(workerSenderMark(resting, 'failed', 1).mark).toBe('failed')
  expect(workerSenderMark(resting, 'done', 0).mark).toBe('idle')
  expect(workerSenderMark({ ...resting, activity: 'working' }, 'interrupted', 0).mark).toBe(
    'running'
  )
  // Without a record, an ended turn says nothing of its task.
  expect(workerSenderMark(undefined, 'done', 0).mark).toBe('idle')
  expect(workerSenderMark(undefined, 'monitoring', 1).mark).toBe('command')
  expect(workerSenderMark(undefined, 'monitoring', 0).mark).toBe('running')
  expect(workerSenderMark(undefined, undefined, 0).mark).toBeNull()
})

it('reads a coordinator as its own tab does, and claims nothing without its status row', () => {
  const task = (dispatchStatus: 'dispatched' | 'completed') => ({
    orchestration: { taskId: 't', dispatchId: 'd', dispatchStatus }
  })
  expect(coordinatorSenderMark('done', {})).toBe('done')
  expect(coordinatorSenderMark('done', task('completed'))).toBe('done')
  expect(coordinatorSenderMark('done', task('dispatched'))).toBe('idle')
  expect(coordinatorSenderMark('failed', {})).toBe('failed')
  expect(coordinatorSenderMark('interrupted', {})).toBe('stopped')
  expect(coordinatorSenderMark('waiting', {})).toBe('question')
  expect(coordinatorSenderMark('monitoring', { children: [child('command')] })).toBe('command')
  expect(coordinatorSenderMark('unverifiable', {})).toBeNull()
  expect(coordinatorSenderMark('working', undefined)).toBe('running')
  expect(coordinatorSenderMark('done', undefined)).toBeNull()
  expect(coordinatorSenderMark(undefined, {})).toBeNull()
  expect(coordinatorSenderMark(undefined, undefined)).toBeNull()
})

it('leads with what waits on someone, then failure, work and rest', () => {
  expect(leadingAgentMark(['done', 'running', 'failed', 'question'])).toBe('question')
  expect(leadingAgentMark(['command', 'running'])).toBe('running')
  expect(leadingAgentMark(['idle', 'stopped', 'command'])).toBe('command')
  expect(leadingAgentMark(['done', null, 'idle'])).toBe('idle')
  expect(leadingAgentMark([null])).toBeNull()
})
