import { prefixRpcMethodGroup, type LazyRpcMethodGroup } from '../lazy-rpc-method-group'

export const LAZY_INTEGRATION_RPC_METHOD_GROUPS: readonly LazyRpcMethodGroup[] = [
  prefixRpcMethodGroup(
    ['bots.', 'mcpServers.', 'webhooks.'],
    async () => (await import('./bot-rpc-methods')).BOT_RPC_METHODS,
    { exactNames: ['worktree.releaseBotHome'] }
  ),
  prefixRpcMethodGroup(
    ['connector.'],
    async () => (await import('./connectors/connector')).CONNECTOR_METHODS
  ),
  prefixRpcMethodGroup(['speech.'], async () => (await import('./speech/speech')).SPEECH_METHODS),
  prefixRpcMethodGroup(
    ['hostedReview.'],
    async () => (await import('./source-control/reviews/hosted-review')).HOSTED_REVIEW_METHODS
  ),
  prefixRpcMethodGroup(
    ['computer.'],
    async () => (await import('./computer/computer')).COMPUTER_METHODS
  ),
  prefixRpcMethodGroup(['automation.', 'runtime.automaticWork.'], async () => {
    const [{ AUTOMATION_METHODS }, { AUTOMATIC_WORK_METHODS }] = await Promise.all([
      import('./automations/automations'),
      import('./automations/automatic-work')
    ])
    return [...AUTOMATION_METHODS, ...AUTOMATIC_WORK_METHODS]
  }),
  prefixRpcMethodGroup(['skills.'], async () => (await import('./skills/skills')).SKILL_METHODS),
  prefixRpcMethodGroup(
    ['linkPreview.'],
    async () => (await import('./link-preview/link-preview')).LINK_PREVIEW_METHODS
  ),
  prefixRpcMethodGroup(
    ['diagnostics.'],
    async () => (await import('./host-management/diagnostics')).DIAGNOSTICS_METHODS
  ),
  prefixRpcMethodGroup(
    ['managedServer.'],
    async () => (await import('./host-management/managed-server')).MANAGED_SERVER_METHODS
  )
]
