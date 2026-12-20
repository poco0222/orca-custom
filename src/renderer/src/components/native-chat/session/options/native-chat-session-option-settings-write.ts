import type { NativeChatSessionOptionSettingsMutation } from '../../../../../../shared/native-chat/input/native-chat-session-options'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { AgentPickerDraft } from '../../../../../../shared/agent-launch/picker/agent-launch-picker'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import type { AgentSessionOptionsResult } from '../../../../../../shared/agent-session/options/protocol/agent-session-options-result'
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

/** The options a new chat launch sends: its own chat ones, else the shared launch ones. */
export function launchedChatOptions(
  inputs:
    | {
        chatSessionOptions?: Readonly<Record<string, string>>
        sessionOptions?: Readonly<Record<string, string>>
      }
    | undefined
): Readonly<Record<string, string>> | undefined {
  return inputs?.chatSessionOptions ?? inputs?.sessionOptions
}

/** Which of a new Codex chat's model and effort the user set by hand; false clears an earlier mark. */
export type CodexLaunchEdits = { readonly model?: boolean; readonly effort?: boolean }

/** The picks a new Codex chat remembers: only what the user changed, as the chat actually sent it.
 *  An effort changed without a model stays under that model without making it the default. */
export function codexLaunchPicks(
  edited: CodexLaunchEdits,
  launched: Readonly<Record<string, string>> | undefined,
  model: string | undefined
): ApplyPicks['picks'] {
  if (!model) {
    return []
  }
  const pickedModel = edited.model === true && launched?.model === model
  const effort = edited.effort === true ? launched?.effort : undefined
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

/** What the user chose in a launch picker: its own edits, or a search result's named model and
 *  effort when the chat still sends them. A level set back to Default chose nothing. */
export function pickerCodexLaunchEdits(
  draft: AgentPickerDraft | undefined,
  preset: { model?: string; effort?: string } | undefined,
  launched: Readonly<Record<string, string>> | undefined
): CodexLaunchEdits {
  if (draft?.agent !== 'codex') {
    return {}
  }
  const edits = draft.acceptedEdits?.choices
  const effortCleared = edits?.options?.effort === null
  return {
    model:
      launched?.model !== undefined &&
      (typeof edits?.model === 'string' || launched.model === preset?.model),
    effort:
      !effortCleared &&
      launched?.effort !== undefined &&
      (typeof edits?.options?.effort === 'string' || launched.effort === preset?.effort)
  }
}

/** Remember a new Codex chat's hand-set pair once the chat exists, on the host that owns it.
 *  An effort alone keys to the model the chat sent, else the one it was created on. */
export function rememberCodexLaunchEdits(args: {
  target: RuntimeClientTarget | null
  edits: CodexLaunchEdits | undefined
  launched: Readonly<Record<string, string>> | undefined
  /** This machine's own seed; never passed for another host. */
  localSeedModel?: string
  settlement: Promise<StructuredAgentLaunchSettlement> | undefined
}): void {
  const { target, edits, launched, settlement } = args
  if (!target || !settlement || !(edits?.model === true || edits?.effort === true)) {
    return
  }
  const original =
    target.kind === 'environment' ? getRuntimeEnvironmentRevision(target.environmentId) : undefined
  if (target.kind === 'environment' && original === undefined) {
    return
  }
  const options = () =>
    target.kind === 'environment'
      ? {
          expectedEnvironmentPairingRevision: resolveContinuedRuntimeEnvironmentRevision(
            target.environmentId,
            original
          )
        }
      : {}
  void settlement
    .then(async (settled) => {
      if (settled.kind !== 'structured') {
        return
      }
      const created =
        launched?.model === undefined
          ? await callStructuredAgentSession<AgentSessionOptionsResult>(
              target,
              'agentSession.options',
              { sessionId: settled.sessionId },
              options()
            ).then(
              (result) => result.current.model,
              () => undefined
            )
          : undefined
      const model =
        launched?.model ?? created ?? (target.kind === 'local' ? args.localSeedModel : undefined)
      const picks = codexLaunchPicks(edits, launched, model)
      if (!picks.length) {
        return
      }
      const mutation: ApplyPicks = {
        type: 'apply-picks',
        agent: 'codex',
        picks,
        sessionId: settled.sessionId
      }
      return enqueueSessionOptionSettingsWrite(target, mutation, options())
    })
    .catch(() => undefined)
}
