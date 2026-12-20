import type { NativeChatSessionOptionSettingsMutation } from '../../../../../../shared/native-chat/input/native-chat-session-options'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { AgentPickerDraft } from '../../../../../../shared/agent-launch/picker/agent-launch-picker'
import type { StructuredAgentLaunchSettlement } from '@/lib/agent-session/launch/continuation/structured-agent-launch-settlement'
import {
  getRuntimeEnvironmentRevision,
  resolveContinuedRuntimeEnvironmentRevision
} from '@/runtime/rpc/environment-revisions/runtime-environment-revision'

type ApplyPicks = Extract<NativeChatSessionOptionSettingsMutation, { type: 'apply-picks' }>

/** Forward session-scoped picks to the owning runtime for bot ownership and chat defaults. */
export function enqueueSessionOptionSettingsWrite(
  target: RuntimeClientTarget,
  mutation: NativeChatSessionOptionSettingsMutation,
  options: { expectedEnvironmentPairingRevision?: number } = {}
): Promise<void> {
  if (mutation.type !== 'apply-picks' || !mutation.sessionId) {
    return Promise.resolve()
  }
  return callRuntimeRpc(target, 'settings.mutateNativeChatSessionOptions', mutation, options)
    .then(() => undefined)
    .catch(() => undefined)
}

/** The picks a new Codex chat remembers: only what the user changed, as the chat actually sent it.
 *  An effort changed without a model stays under that model without making it the default. */
export function codexLaunchPicks(
  edited: { model: boolean; effort: boolean },
  launched: Readonly<Record<string, string>> | undefined,
  seededModel: string | undefined
): ApplyPicks['picks'] {
  const model = launched?.model ?? seededModel
  if (!model) {
    return []
  }
  const pickedModel = edited.model && launched?.model !== undefined
  const effort = edited.effort ? launched?.effort : undefined
  return [
    ...(pickedModel ? [{ modelId: model, optionId: 'model', value: model }] : []),
    ...(effort
      ? [
          {
            modelId: model,
            optionId: 'effort',
            value: effort,
            ...(pickedModel ? {} : { adoptModelAsLaunchDefault: false })
          }
        ]
      : [])
  ]
}

/** Only the model and effort the user set in the launch picker, as the new chat actually sent them. */
export function interactiveCodexLaunchPicks(
  draft: AgentPickerDraft | undefined,
  launched: Readonly<Record<string, string>> | undefined,
  seededModel: string | undefined
): ApplyPicks['picks'] {
  const edits = draft?.acceptedEdits?.choices
  if (draft?.agent !== 'codex' || !edits) {
    return []
  }
  return codexLaunchPicks(
    { model: typeof edits.model === 'string', effort: typeof edits.options?.effort === 'string' },
    launched,
    seededModel
  )
}

/** Record a picker launch's explicit Codex pair once its chat exists, on the host that owns it. */
export function rememberInteractiveCodexLaunchPicks(
  target: RuntimeClientTarget | null,
  picks: ApplyPicks['picks'],
  settlement: Promise<StructuredAgentLaunchSettlement> | undefined
): void {
  if (!target || !picks.length || !settlement) {
    return
  }
  const original =
    target.kind === 'environment' ? getRuntimeEnvironmentRevision(target.environmentId) : undefined
  if (target.kind === 'environment' && original === undefined) {
    return
  }
  void settlement
    .then((settled) => {
      if (settled.kind !== 'structured') {
        return
      }
      const mutation: ApplyPicks = {
        type: 'apply-picks',
        agent: 'codex',
        picks,
        sessionId: settled.sessionId
      }
      return target.kind === 'environment'
        ? enqueueSessionOptionSettingsWrite(target, mutation, {
            expectedEnvironmentPairingRevision: resolveContinuedRuntimeEnvironmentRevision(
              target.environmentId,
              original
            )
          })
        : enqueueSessionOptionSettingsWrite(target, mutation)
    })
    .catch(() => undefined)
}
