import { it, expect, vi } from 'vitest'
import { formatPluginDevWatchEvent } from './dev-watch/plugin-dev-watch-events'
import { RuntimeClient } from '../runtime/client'
import { RuntimeClientError, RuntimeRpcFailureError } from '../runtime/connection/types'
import { translatePluginRpcError } from './plugin-runtime'
import { perPluginFailureCommands } from './plugin-approval-rerun'
import { bindPluginDevWatchHost } from './dev-watch/plugin-dev-watch'

it.each(
  [['--pairing-code', 'private-code'], ['--pairing-code=private-code']].map((args) => ({ args }))
)('requires the same pairing without printing it for $args', async ({ args }) => {
  const client = new RuntimeClient('/tmp/orca-unused', 1000, 'private-code', null)
  const ctx = {
    client,
    flags: new Map([['pairing-code', 'private-code']]),
    cwd: '/',
    json: true,
    rawArgs: ['plugin', 'update', '--all', ...args]
  }
  const approval = { pluginKey: 'acme.demo', approvalFingerprint: 'ap1-new' }
  const refusal = (data: unknown) =>
    new RuntimeRpcFailureError({
      id: '1',
      ok: false,
      error: { code: 'approval_required', message: 'approval', data }
    })
  vi.spyOn(client, 'call').mockRejectedValue(refusal(approval))
  const watch = bindPluginDevWatchHost(
    { ...ctx, rawArgs: [...args, 'plugin', 'dev', 'watch', '/src', '--approve', 'old'] },
    '/src'
  )
  const result = await watch.approvalNeeded()
  if (!result) {
    throw new Error('missing approval')
  }
  const event = { ...result, type: 'approval' as const, pluginKey: approval.pluginKey }
  const single = JSON.stringify(event)
  const error = translatePluginRpcError(
    ctx,
    'plugins.update',
    refusal({ approvals: [approval], nextSteps: [null, 42, 'keep'] })
  )
  if (!(error instanceof RuntimeClientError)) {
    throw error
  }
  const batch = JSON.stringify(error.data)
  const failed = perPluginFailureCommands(ctx, [
    { pluginKey: 'acme.bad', code: 'failed', message: 'failed' }
  ])[0]
  for (const output of [single, formatPluginDevWatchEvent(event), batch, failed]) {
    expect(output).not.toContain('private-code')
    expect(output).toContain('--pairing-code')
  }
  expect(single).toContain('plugin dev reload')
  expect(single).toContain('--approve ap1-new')
  expect(batch).toContain('keep')
  expect(batch).toContain('update acme.demo')
  expect(failed).toContain('update acme.bad')
})
