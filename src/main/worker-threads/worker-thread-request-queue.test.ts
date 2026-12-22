import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { inProcessWorker } from './in-process-worker.test-fixture'
import { WorkerThreadRequestQueue } from './worker-thread-request-queue'
import type { WorkerRequestTransport } from './worker-thread-transport'

type Request = { id: number; name: string }
type Response = { id: number; name: string }

function isRequest(value: unknown): value is Request {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'number' &&
    'name' in value &&
    typeof value.name === 'string'
  )
}

class ControlledWorker extends EventEmitter implements WorkerRequestTransport {
  readonly received: string[] = []
  private readonly termination = Promise.withResolvers<number>()

  unref(): void {}

  postMessage(request: unknown): void {
    if (!isRequest(request)) {
      throw new Error('Unexpected worker request payload')
    }
    this.received.push(request.name)
    if (request.name !== 'stuck') {
      queueMicrotask(() => this.emit('message', request))
    }
  }

  terminate(): Promise<number> {
    return this.termination.promise
  }

  finishRetirement(): void {
    this.emit('exit', 0)
    this.termination.resolve(0)
  }

  failTermination(): void {
    this.termination.reject(new Error('termination failed'))
  }
}

function retirementQueue() {
  const workers: ControlledWorker[] = []
  const queue = new WorkerThreadRequestQueue<Request, Response>({
    name: 'test-db',
    factory: () => {
      const worker = new ControlledWorker()
      workers.push(worker)
      return worker
    },
    idleTeardownMs: 1_000,
    maxConsecutiveDeaths: 2,
    awaitRetirement: true,
    deadlineIncludesQueue: true,
    createUnavailableError: (message) => new Error(message),
    describeTimeout: (ms) => `timeout ${ms}`,
    describeExit: (code) => `exit ${code}`,
    describeCrashLoop: (last) => `crash loop ${last}`,
    onUnavailable: () => {}
  })
  return { queue, workers }
}

describe('WorkerThreadRequestQueue abortWhileQueuedOnly', () => {
  it('withdraws only the queued call; the running one finishes on the same worker', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { factory, controls } = inProcessWorker<Request>(async (request) => {
      if (request.name === 'running') {
        await gate
      }
      return { id: request.id, name: request.name }
    })
    const queue = new WorkerThreadRequestQueue<Request, Response>({
      factory,
      idleTeardownMs: 60_000,
      maxConsecutiveDeaths: 3,
      createUnavailableError: (message) => new Error(message),
      describeTimeout: (ms) => `timeout ${ms}`,
      describeExit: (code) => `exit ${code}`,
      describeCrashLoop: (last) => `crash loop ${last}`,
      onUnavailable: () => {}
    })
    const deadline = new AbortController()
    const running = queue.dispatch(
      (id) => ({ id, name: 'running' }),
      10_000,
      deadline.signal,
      undefined,
      true
    )
    const queued = queue.dispatch(
      (id) => ({ id, name: 'queued' }),
      10_000,
      deadline.signal,
      undefined,
      true
    )
    const queuedOutcome = queued.then(
      () => 'resolved',
      () => 'rejected'
    )

    deadline.abort(new Error('deadline'))
    expect(await queuedOutcome).toBe('rejected')
    release()
    await expect(running).resolves.toMatchObject({ name: 'running' })

    const after = await queue.dispatch((id) => ({ id, name: 'after' }), 10_000)
    expect(after.name).toBe('after')
    expect(controls.spawned).toBe(1)
    queue.dispose()
  })
})

describe('WorkerThreadRequestQueue retirement wait', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('keeps the exit fence after failed termination and drops timed out or canceled work', async () => {
    vi.useFakeTimers()
    const { queue, workers } = retirementQueue()
    const abort = new AbortController()
    const stuck = expect(queue.dispatch((id) => ({ id, name: 'stuck' }), 10)).rejects.toThrow(
      'timeout 10'
    )
    const canceled = expect(
      queue.dispatch((id) => ({ id, name: 'canceled' }), 500, abort.signal)
    ).rejects.toThrow('withdrawn')
    const expired = expect(queue.dispatch((id) => ({ id, name: 'expired' }), 20)).rejects.toThrow(
      'timeout 20'
    )
    const live = queue.dispatch((id) => ({ id, name: 'live' }), 500)
    await vi.advanceTimersByTimeAsync(10)
    workers[0].failTermination()
    workers[0].emit('error', new Error('late error'))
    abort.abort(new Error('withdrawn'))
    await vi.advanceTimersByTimeAsync(10)
    await Promise.all([stuck, canceled, expired])
    expect(workers).toHaveLength(1)
    expect(workers[0].received).toEqual(['stuck'])
    workers[0].finishRetirement()
    await expect(live).resolves.toEqual({ id: 4, name: 'live' })
    expect(workers[1].received).toEqual(['live'])
    queue.dispose()
  })

  it('waits for a retiring worker, preserves queued order, and runs on the new worker', async () => {
    vi.useFakeTimers()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { queue, workers } = retirementQueue()

    await expect(queue.dispatch((id) => ({ id, name: 'warmup' }), 10_000)).resolves.toMatchObject({
      name: 'warmup'
    })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(queue.isRetiring).toBe(true)

    const settled: string[] = []
    const first = queue.dispatch((id) => ({ id, name: 'first' }), 10_000)
    const second = queue.dispatch((id) => ({ id, name: 'second' }), 10_000)
    const third = queue.dispatch((id) => ({ id, name: 'third' }), 10_000)
    for (const call of [first, second, third]) {
      void call.then((response) => settled.push(response.name))
    }

    await vi.advanceTimersByTimeAsync(1_000)
    expect(settled).toEqual([])
    expect(workers).toHaveLength(1)

    workers[0].finishRetirement()
    await expect(Promise.all([first, second, third])).resolves.toEqual([
      { id: 2, name: 'first' },
      { id: 3, name: 'second' },
      { id: 4, name: 'third' }
    ])
    expect(workers).toHaveLength(2)
    expect(workers[1].received).toEqual(['first', 'second', 'third'])
    expect(warn).not.toHaveBeenCalled()
    queue.dispose()
  })

  it('falls back to the unavailable error after the wait bound and logs once', async () => {
    vi.useFakeTimers()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { queue, workers } = retirementQueue()

    await queue.dispatch((id) => ({ id, name: 'warmup' }), 10_000)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(queue.isRetiring).toBe(true)

    const outcomes: string[] = []
    const first = queue
      .dispatch((id) => ({ id, name: 'first' }), 10_000)
      .then(
        () => outcomes.push('resolved:first'),
        (error: Error) => outcomes.push(`rejected:${error.message}`)
      )
    const second = queue
      .dispatch((id) => ({ id, name: 'second' }), 10_000)
      .then(
        () => outcomes.push('resolved:second'),
        (error: Error) => outcomes.push(`rejected:${error.message}`)
      )

    await vi.advanceTimersByTimeAsync(1_999)
    expect(outcomes).toEqual([])
    expect(warn).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    await Promise.all([first, second])
    expect(outcomes).toEqual([
      'rejected:previous worker still exiting',
      'rejected:previous worker still exiting'
    ])
    expect(workers).toHaveLength(1)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]?.[0])).toContain('test-db')
    expect(String(warn.mock.calls[0]?.[0])).toContain('2')

    workers[0].finishRetirement()
    await Promise.resolve()
    expect(workers).toHaveLength(1)
    queue.dispose()
  })
})
