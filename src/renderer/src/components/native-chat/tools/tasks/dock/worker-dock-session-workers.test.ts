import { expect, it } from 'vitest'
import type { OrchestrationSessionWorker } from '../../../../../../../shared/orchestration-session-workers'
import { workerFacts } from './worker-dock-session-workers'

const HOUR = 60 * 60_000
const NOW = 100 * HOUR

function worker(
  dispatchId: string,
  patch: Partial<OrchestrationSessionWorker>
): OrchestrationSessionWorker {
  return {
    dispatchId,
    taskId: dispatchId,
    runId: 'run',
    title: dispatchId,
    agent: 'codex',
    state: 'completed',
    liveness: 'exited',
    host: 'local',
    worktreeId: null,
    paneKey: null,
    chatSessionId: `chat-${dispatchId}`,
    startedAt: NOW - 3 * HOUR,
    settledAt: NOW - HOUR,
    ...patch
  }
}

it('counts what a resting worker left running by its status row, not by its record', () => {
  // The host's wait lists a monitor and a workflow as commands too.
  const waiting = worker('waiting', {
    state: 'working',
    activity: 'done',
    settledAt: null,
    backgroundWait: { since: NOW, commands: ['Watch the log', 'Nightly workflow', 'pnpm test'] }
  })
  expect(workerFacts('idle', waiting, { leftCommands: 1 })).toEqual({
    leftRunning: { commands: 1 }
  })
  expect(workerFacts('idle', waiting, { leftCommands: 0 })).toEqual({
    leftRunning: { commands: 0 }
  })
  // No status row proves no command.
  expect(workerFacts('idle', waiting, undefined)).toEqual({ leftRunning: { commands: 0 } })
  expect(workerFacts('idle', waiting, { cutShort: 'failed', leftCommands: 1 })).toEqual({
    cutShort: 'failed'
  })
  expect(workerFacts('running', waiting, { leftCommands: 1 })).toBeNull()
})
