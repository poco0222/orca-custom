import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { PreflightStatus } from '../../../../../preload/api/preflight/preflight-api'
import type { HostIntegrationAdapter } from '../task-trackers/use-host-integration-connection'

const failedResult = (error: string) => ({ ok: false as const, error })
const unusedWrite = async () => failedResult('Operation not supported')
const PREFLIGHT_TIMEOUT_MS = 15_000

export const PREFLIGHT_ADAPTER: HostIntegrationAdapter<
  PreflightStatus | null,
  never,
  { ok: false; error: string },
  never,
  never
> = {
  refreshOnReconnect: true,
  notConnected: null,
  readStatus: async (target, signal, fresh = false) =>
    target.kind === 'environment'
      ? callRuntimeRpc<PreflightStatus>(
          target,
          'preflight.check',
          { force: fresh },
          { signal, timeoutMs: PREFLIGHT_TIMEOUT_MS }
        )
      : window.api.preflight.check({ force: fresh }),
  connect: unusedWrite,
  test: unusedWrite,
  disconnect: async () => {},
  afterConnect: (_, status) => status,
  afterTest: (_, __, status) => status,
  afterDisconnect: (_, status) => status,
  failedResult,
  updateHostToChange: () => '',
  hostUnreachable: (t, host) =>
    t('components.integrations.hostUnreachable', "Couldn't reach {{host}}.", { host })
}
