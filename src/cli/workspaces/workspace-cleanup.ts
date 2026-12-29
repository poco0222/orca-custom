import type {
  WorkspaceCleanupPreview,
  WorkspaceCleanupReport,
  WorkspaceCleanupRun
} from '../../shared/workspace-cleanup/workspace-cleanup-run'
import type { RuntimeRpcSuccess } from '../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
import { HISTORY_NOTICE } from '../specs/workspace-cleanup'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import {
  formatWorkspaceCleanupPreview,
  formatWorkspaceCleanupReport,
  formatWorkspaceCleanupRun
} from './workspace-cleanup-format'

// Preview reads Git for every workspace; a run also re-checks and removes each match before it answers.
const WORKSPACE_CLEANUP_EVALUATE_TIMEOUT_MS = 10 * 60_000

async function callWorkspaceCleanup<TResult>(
  client: HandlerContext['client'],
  method: 'workspaceCleanup.preview' | 'workspaceCleanup.runNow' | 'workspaceCleanup.report',
  params?: unknown
): Promise<RuntimeRpcSuccess<TResult>> {
  try {
    return await client.call<TResult>(
      method,
      params,
      method === 'workspaceCleanup.report'
        ? undefined
        : { timeoutMs: WORKSPACE_CLEANUP_EVALUATE_TIMEOUT_MS }
    )
  } catch (error) {
    if (error instanceof RuntimeClientError && error.code === 'method_not_found') {
      throw new RuntimeClientError(
        'incompatible_runtime',
        'This Orca host does not support workspace cleanup commands yet. Update Orca on that host.'
      )
    }
    if (
      error instanceof RuntimeClientError &&
      error.code === 'runtime_timeout' &&
      method === 'workspaceCleanup.runNow'
    ) {
      throw new RuntimeClientError(
        'runtime_timeout',
        'Timed out waiting for the cleanup run. It may still be going on the host; check `orca workspace cleanup report`.'
      )
    }
    throw error
  }
}

export const WORKSPACE_CLEANUP_HANDLERS: Record<string, CommandHandler> = {
  'workspace cleanup preview': async ({ client, json }) => {
    const response = await callWorkspaceCleanup<WorkspaceCleanupPreview>(
      client,
      'workspaceCleanup.preview'
    )
    printResult(
      { ...response, result: { ...response.result, historyNotice: HISTORY_NOTICE } },
      json,
      (preview) => `${preview.historyNotice}\n\n${formatWorkspaceCleanupPreview(preview)}`
    )
  },
  'workspace cleanup run': async ({ client, json }) => {
    const response = await callWorkspaceCleanup<WorkspaceCleanupRun>(
      client,
      'workspaceCleanup.runNow',
      { trigger: 'cli' }
    )
    printResult(response, json, formatWorkspaceCleanupRun)
  },
  'workspace cleanup report': async ({ client, json }) => {
    printResult(
      await callWorkspaceCleanup<WorkspaceCleanupReport>(client, 'workspaceCleanup.report'),
      json,
      formatWorkspaceCleanupReport
    )
  }
}
