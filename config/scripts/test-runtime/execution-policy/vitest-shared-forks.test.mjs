// @orca-isolated-worker
import { afterEach, expect, it, vi } from 'vitest'
import { ForksPoolWorker } from 'vitest/node'
import { sharedForks } from './vitest-shared-forks.ts'

function environment(name = 'node', url = 'a') {
  return { name, options: { nested: { url } } }
}

function createWorker() {
  return sharedForks.createPoolWorker({
    environment: environment(),
    project: { vitest: { logger: {} } },
    distPath: '.',
    execArgv: [],
    env: {}
  })
}

afterEach(() => vi.restoreAllMocks())

it('keeps the same pool and environment constraints on every reuse check', () => {
  const worker = createWorker()
  expect(worker.name).toBe(sharedForks.name)
  expect(worker.name).not.toBe('forks')
  const compatible = (env) => worker.canReuse({ context: { environment: env } })
  expect(compatible(environment('happy-dom'))).toBe(false)
  expect(compatible(environment('node', 'b'))).toBe(false)
  expect(compatible(environment())).toBe(true)
})

it('counts files once per dispatch across repeated reuse checks and unrelated messages', () => {
  vi.spyOn(ForksPoolWorker.prototype, 'send').mockImplementation(() => {})
  const worker = createWorker()
  const task = { context: { environment: environment() } }
  const request = (type, count) => ({
    __vitest_worker_request__: true,
    type,
    context: { files: Array(count) }
  })
  const messages = [request('start', 0), { t: 'q', type: 'run' }, request('collect', 49)]
  for (const message of messages) {
    worker.send(message)
  }
  for (let i = 0; i < 101; i++) {
    expect(worker.canReuse(task)).toBe(true)
  }
  const run = request('run', 1)
  worker.send(run)
  expect(worker.canReuse(task)).toBe(false)
  expect(worker.canReuse(task)).toBe(false)
  expect(createWorker().canReuse(task)).toBe(true)
})
