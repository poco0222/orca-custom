import { unrefTimer } from '../../shared/timers/unref-timer'
import { UTILITY_WORKER_HOST_PAUSED } from '../utility-worker-host/utility-worker-host-protocol'
import type { WorkerRequestTransport, WorkerThreadFactory } from './worker-thread-transport'

const RETIREMENT_WAIT_MS = 2_000

function ignoreRetiredWorkerError(): void {}

/** Clients own request state and must fail queued calls when spawning fails. */
export class LazyWorkerThreadHost<TResponse> {
  private worker: WorkerRequestTransport | null = null
  private idleTimer: ReturnType<typeof setTimeout> | null = null
  private retirementWait: { timer: ReturnType<typeof setTimeout>; resume: () => void } | null = null
  private cleanupListeners: (() => void) | null = null
  private reportedUnavailable = false
  private lastSpawnFailure: unknown
  private retiring: { completion: Promise<void>; failure?: unknown } | null = null

  constructor(
    private readonly options: {
      name?: string
      factory: WorkerThreadFactory
      idleTeardownMs: number
      onMessage: (response: TResponse) => void
      onError: (error: Error) => void
      onExit: (code: number) => void
      /** No active or queued requests; checked again at idle expiry. */
      isIdle: () => boolean
      /** Called only for the first spawn failure. */
      onUnavailable: (error: unknown) => void
      /** Native calls can delay termination; wait for exit before spawning another worker (#24572). */
      awaitRetirement?: boolean
      /** A failed termination does not prove that the worker released its resources. */
      strictRetirement?: boolean
    }
  ) {}

  get current(): WorkerRequestTransport | null {
    return this.worker
  }

  get isRetiring(): boolean {
    return this.retiring !== null
  }

  /** Why the last spawn failed, so callers can tell the user (e.g. a paused worker host). */
  get spawnFailure(): unknown {
    return this.lastSpawnFailure
  }

  /** Returns null if spawning fails or a previous worker is still retiring. */
  ensure(): WorkerRequestTransport | null {
    if (this.worker) {
      return this.worker
    }
    if (this.retiring) {
      return null
    }
    try {
      const worker = this.options.factory()
      const onMessage = (response: TResponse): void => this.options.onMessage(response)
      const onError = (error: Error): void => this.options.onError(error)
      const onExit = (code: number): void => this.options.onExit(code)
      worker.on('message', onMessage)
      worker.on('error', onError)
      worker.on('exit', onExit)
      this.cleanupListeners = () => {
        worker.off('message', onMessage)
        worker.off('error', onError)
        worker.off('exit', onExit)
      }
      // Never keep the app alive for background work.
      worker.unref?.()
      this.worker = worker
      this.lastSpawnFailure = undefined
      return worker
    } catch (err) {
      this.lastSpawnFailure = err
      if (!this.reportedUnavailable) {
        this.reportedUnavailable = true
        this.options.onUnavailable(err)
      }
      return null
    }
  }

  destroy(): void {
    this.clearRetirementWait()
    this.clearIdleTimer()
    const worker = this.worker
    this.worker = null
    if (!worker) {
      return
    }
    this.cleanupListeners?.()
    this.cleanupListeners = null
    worker.removeAllListeners()
    // A queued worker error can arrive after the owner detaches during termination.
    worker.on('error', ignoreRetiredWorkerError)
    if (!this.options.awaitRetirement) {
      void worker.terminate().catch(() => {})
      return
    }
    const retirement: { completion: Promise<void>; failure?: unknown } = {
      completion: Promise.resolve()
    }
    this.retiring = retirement
    let proveExit!: () => void
    const exitProof = new Promise<void>((resolve) => {
      proveExit = resolve
    })
    const onExit = (): void => {
      worker.off('exit', onExit)
      if (this.retiring === retirement) {
        this.retiring = null
        const wait = this.retirementWait
        this.clearRetirementWait()
        wait?.resume()
      }
      proveExit()
    }
    worker.on('exit', onExit)
    const terminated = worker.terminate().then(onExit, (error: unknown) => {
      if (this.options.strictRetirement) {
        retirement.failure = error
      } else {
        onExit()
      }
    })
    retirement.completion = Promise.race([exitProof, terminated])
  }

  async retired(): Promise<void> {
    const retirement = this.retiring
    await retirement?.completion
    if (this.retiring === retirement && retirement?.failure !== undefined) {
      throw retirement.failure
    }
  }

  waitForRetirement(onReady: () => void, onUnavailable: () => void): void {
    if (this.retirementWait) {
      return
    }
    const timer = setTimeout(() => {
      this.retirementWait = null
      onUnavailable()
    }, RETIREMENT_WAIT_MS)
    unrefTimer(timer)
    this.retirementWait = { timer, resume: onReady }
  }

  private clearRetirementWait(): void {
    if (this.retirementWait) {
      clearTimeout(this.retirementWait.timer)
      this.retirementWait = null
    }
  }

  warnUnavailable(queueLength: number): string {
    if (this.isRetiring) {
      const reason = 'previous worker still exiting'
      console.warn(
        `[worker-threads] ${this.options.name ?? 'worker-thread'} unavailable (${reason}); failing ${queueLength} queued call(s)`
      )
      return reason
    }
    const failure = this.lastSpawnFailure
    return failure instanceof Error &&
      'code' in failure &&
      failure.code === UTILITY_WORKER_HOST_PAUSED
      ? failure.message
      : 'worker spawn failed'
  }

  scheduleIdleTeardown(): void {
    this.clearRetirementWait()
    this.clearIdleTimer()
    if (!this.worker) {
      return
    }
    const timer = setTimeout(() => {
      this.idleTimer = null
      // Recheck idle state so requests arriving during the delay survive.
      if (this.options.isIdle()) {
        this.destroy()
      }
    }, this.options.idleTeardownMs)
    unrefTimer(timer)
    this.idleTimer = timer
  }

  clearIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
  }
}
