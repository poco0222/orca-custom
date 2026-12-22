import {
  terminalLaunchFacts,
  type TerminalLaunchResult
} from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { StructuredAgentId } from '../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import { assertCliConversationWritersExited } from '../../agent-session/lifecycle/structured-agent-cli-writers'
import type { EnrichedAgentHookEventPayload } from '../../../agent-hooks/server/server-types'
import type { AgentSessionRecord } from '../../../../shared/agent-session/lifecycle/agent-session-record'
import { CLI_CONVERSATION_ADOPTING_AGENTS } from '../../../../shared/agent-session/view/structured-agent-cli-conversation-adoption'
import { recordConversationKey } from '../../../native-chat/conversation-adoption/structured-conversation-key'
import type { StructuredAgentCliSourceRoute } from '../../../native-chat/conversation-adoption/structured-agent-cli-source'
import type { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import type { TerminalIdentityReadContext } from '../../terminal/query/terminal-identity-read-context'
import { OrcaRuntimeWithGetWorktreePs } from '../../workspaces/process-listing/workspace-process-listing'

export abstract class OrcaRuntimeWithStructuredSessionCliWriterHost extends OrcaRuntimeWithGetWorktreePs {
  abstract getTerminalHandleForPaneKey(
    paneKey: string,
    context?: TerminalIdentityReadContext
  ): string | null

  getStructuredAgentCliSourceRoute(source: {
    workspaceId: string
    paneKey: string
  }): StructuredAgentCliSourceRoute {
    const pty = this.getPtyRecordForPaneKey(source.paneKey)
    if (!pty) {
      return 'unknown'
    }
    const pane = this.resolveTerminalPane(source.paneKey, source.workspaceId)
    if (pane.ptyId !== pty.ptyId || pty.worktreeId !== source.workspaceId) {
      return 'unknown'
    }
    return pty.connectionId ||
      pty.isWsl ||
      pty.wslDistro ||
      pane.executionHostId !== LOCAL_EXECUTION_HOST_ID
      ? 'unsupported'
      : 'native-local'
  }

  rememberSavedTerminalLaunchResult(ptyId: string, result: TerminalLaunchResult): void {
    const pty = this.ptysById.get(ptyId)
    if (pty && result.savedResumeDecision) {
      pty.savedTerminalLaunchResult = {
        incarnationId: pty.incarnationId,
        launchConfig: pty.launchConfig,
        launchToken: pty.launchToken,
        result: terminalLaunchFacts(result)
      }
    }
  }

  getTerminalLaunchResult(ptyId: string): TerminalLaunchResult | undefined {
    const pty = this.ptysById.get(ptyId)
    const saved = pty?.savedTerminalLaunchResult
    if (!pty) {
      return undefined
    }
    return terminalLaunchFacts({
      ...(saved?.incarnationId === pty.incarnationId &&
      saved.launchConfig === pty.launchConfig &&
      saved.launchToken === pty.launchToken
        ? saved.result
        : {}),
      launchAgent: pty.launchAgent ?? undefined,
      launchToken: pty.launchToken ?? undefined,
      launchConfig: pty.launchConfig ?? undefined
    })
  }

  /** A local hook that names its agent process supersedes the launch result saved for this PTY. */
  clearSavedTerminalLaunchOnAgentHook(event: EnrichedAgentHookEventPayload): void {
    const pty = this.getPtyRecordForPaneKey(event.paneKey)
    if (
      pty &&
      event.connectionId === null &&
      !event.structuredHost &&
      event.agentPresence?.process
    ) {
      delete pty.savedTerminalLaunchResult
    }
  }

  protected async assertStructuredChatAcquireAdmissible(record: AgentSessionRecord): Promise<void> {
    const head = record.providerHandleChain.at(-1)
    const key = head ? recordConversationKey(record, head) : null
    if (
      key?.id &&
      Object.values(CLI_CONVERSATION_ADOPTING_AGENTS).some((agents: readonly string[]) =>
        agents.includes(record.provider)
      )
    ) {
      await this.assertStructuredAdoptionTerminalWritersExited(record.provider, key.id)
    }
  }

  assertStructuredResumeTerminalWritersExited(
    agent: StructuredAgentId,
    resumeFrom: { providerSessionId: string; cliSource?: { paneKey: string } }
  ): Promise<void> {
    return this.assertStructuredAdoptionTerminalWritersExited(
      agent,
      resumeFrom.providerSessionId,
      undefined,
      resumeFrom.cliSource?.paneKey
    )
  }

  async assertStructuredAdoptionTerminalWritersExited(
    agent: StructuredAgentId,
    providerSessionId: string,
    closingPaneKeys?: readonly string[],
    sourcePaneKey?: string
  ): Promise<void> {
    let readContext: TerminalIdentityReadContext | undefined
    const terminalIdentityContext = () => (readContext ??= this.createTerminalIdentityReadContext())
    await assertCliConversationWritersExited(
      {
        rows: () => this.getAgentProviderSessionRows(),
        observation: (row) => this.readHookCliWriterObservationFn?.(row) ?? null,
        ptyResolver: () => {
          // One identity read for every key, rather than a scan of all terminals per key.
          const context = terminalIdentityContext()
          return (paneKey) => this.getPtyRecordForPaneKey(paneKey, context)?.ptyId ?? null
        },
        hasActiveWorkerDispatch: () => {
          // Only an absent DB proves there are no workers. A failed read must stop the close.
          const db = this.getExistingOrchestrationDbForReceipts(true)
          if (!db) {
            return () => false
          }
          const context = terminalIdentityContext()
          return (paneKey) => this.paneHasActiveWorkerDispatch(db, paneKey, context)
        }
      },
      agent,
      providerSessionId,
      closingPaneKeys,
      sourcePaneKey
    )
  }

  private paneHasActiveWorkerDispatch(
    db: OrchestrationDb,
    paneKey: string,
    context: TerminalIdentityReadContext
  ): boolean {
    const pty = this.getPtyRecordForPaneKey(paneKey, context)
    const resolvedPaneKey = pty?.paneKey ?? paneKey
    const handle = pty
      ? this.issuePtyHandle(pty, context)
      : this.getTerminalHandleForPaneKey(resolvedPaneKey, context)
    const localDispatch = handle
      ? db.getActiveDispatchForTerminal(handle, resolvedPaneKey)
      : db.getActiveDispatchForPane(resolvedPaneKey)
    if (localDispatch) {
      return true
    }
    if (paneKey !== resolvedPaneKey && db.getActiveDispatchForPane(paneKey)) {
      return true
    }
    const attachment =
      db.findActiveRemoteAttachmentForPane(resolvedPaneKey) ??
      (paneKey !== resolvedPaneKey ? db.findActiveRemoteAttachmentForPane(paneKey) : undefined)
    const processIncarnation = handle ? this.getTerminalProcessIncarnation(handle, context) : null
    if (!processIncarnation) {
      return false
    }
    if (attachment) {
      return db.isRemoteAttachmentProcessCurrent({
        dispatchId: attachment.dispatch_id,
        paneKey: attachment.pane_key ?? resolvedPaneKey,
        processIncarnation
      })
    }
    // Before handover the pane is recorded on the created terminal resource alone.
    const resource = db.getWorkerTerminalResourceByProcessIncarnation(processIncarnation)
    if (!resource) {
      return false
    }
    const dispatchId = resource.owner_dispatch_id
    const identity = { dispatchId, paneKey: resolvedPaneKey, processIncarnation }
    if (db.getDispatchContextById(dispatchId)?.status === 'pending') {
      return db.isObservedWorkerProcessCurrent(identity)
    }
    return (
      db.getRemoteDispatchAttachment(dispatchId)?.state === 'starting' &&
      db.isObservedRemoteAttachmentProcessCurrent(identity)
    )
  }
}
