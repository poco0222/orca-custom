import { isDeepStrictEqual } from 'node:util'
import { ForksPoolWorker, type PoolOptions, type PoolWorker, type WorkerRequest } from 'vitest/node'

const poolName = 'bun-shared-forks'

// Bound growth of Bun's module graph without interrupting a running task or a single-worker batch.
class SharedFork extends ForksPoolWorker {
  override readonly name = poolName
  private readonly environment: PoolOptions['environment']
  private dispatchedFiles = 0

  constructor(options: PoolOptions) {
    super(options)
    this.environment = options.environment
  }

  override send(message: WorkerRequest): void {
    if (
      message?.__vitest_worker_request__ === true &&
      (message.type === 'run' || message.type === 'collect')
    ) {
      this.dispatchedFiles += message.context.files.length
    }
    super.send(message)
  }

  // Vitest can ask twice per handoff. This hook replaces its environment check.
  canReuse: NonNullable<PoolWorker['canReuse']> = ({ context }) =>
    this.dispatchedFiles < 50 &&
    context.environment.name === this.environment.name &&
    isDeepStrictEqual(context.environment.options, this.environment.options)
}

export const sharedForks = {
  name: poolName,
  createPoolWorker: (options: PoolOptions) => new SharedFork(options)
}
