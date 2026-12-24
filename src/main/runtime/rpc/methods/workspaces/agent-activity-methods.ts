import { defineMethod } from '../../core'
import {
  AGENT_ACTIVITY_ORCHESTRATION_METHOD,
  AgentActivityClearParams,
  AgentActivityOrchestrationParams,
  AgentActivitySetReadParams,
  type AgentActivityOrchestrationResult
} from '../../../../../shared/rpc-contract/agent-activity/agent-activity-params'
import {
  AGENT_ACTIVITY_MARK_METHOD,
  AGENT_ACTIVITY_MARKS_METHOD,
  AgentActivityMarkParams,
  AgentActivityMarksParams,
  type AgentActivityMarksResult
} from '../../../../../shared/rpc-contract/agent-activity/agent-activity-marks-params'
import { activityMarkRegistryForStore } from '../../../client/activity-marks/activity-mark-registry'
import { teammateActivityMarkRegistry } from '../../../client/activity-marks/teammate-activity-marks'
import type { RpcCallerScope } from '../../callers/rpc-caller-scope'
import type {
  ActivityMarkPatch,
  ActivityMarks
} from '../../../../../shared/agent-status/activity-marks/activity-mark-patch'
import type { RuntimeStore } from '../../../construction/runtime-store-contract'

function requireActivityMarks(runtime: { requireStore: () => RuntimeStore }) {
  const registry = activityMarkRegistryForStore(runtime.requireStore())
  if (!registry) {
    throw new Error('runtime_unavailable')
  }
  return registry
}

/** The caller's own marks: a teammate's are theirs alone, never the owner's (teammate-rules.ts rule 6). */
function callerActivityMarks(context: {
  runtime: { requireStore: () => RuntimeStore }
  callerScope?: RpcCallerScope
}) {
  const scope = context.callerScope
  if (scope?.kind !== 'bot-share') {
    return requireActivityMarks(context.runtime)
  }
  const registry = teammateActivityMarkRegistry(context.runtime.requireStore(), scope.accountId)
  if (!registry) {
    throw new Error('runtime_unavailable')
  }
  return registry
}

// The host owns read and clear marks, including when its renderer is absent.
// Teammate marks belong to their own registry and must never affect the owner's list.
function applyActivityMarks(
  context: Parameters<typeof callerActivityMarks>[0] & {
    runtime: { noteAgentListFallback: (patch: ActivityMarkPatch) => void }
  },
  build: (requestedAt: number, marks: ActivityMarks) => ActivityMarkPatch | null
): void {
  const registry = callerActivityMarks(context)
  const patch = build(Date.now(), registry.marks())
  if (!patch) {
    throw new Error('agent_activity_needs_desktop_window')
  }
  registry.apply(patch)
  if (context.callerScope?.kind !== 'bot-share') {
    context.runtime.noteAgentListFallback(patch)
  }
}

/** A window's read: the read cutoff, and dropping a manual unread at or before it (one past it marks a later turn). */
function windowlessReadPatch(
  paneKeys: readonly string[],
  cutoff: number,
  marks: ActivityMarks
): ActivityMarkPatch {
  const acknowledged: Record<string, number> = {}
  const unread: Record<string, null> = {}
  for (const key of paneKeys) {
    acknowledged[key] = cutoff
    const marked = marks.manuallyUnreadTurnsByPaneKey[key]
    if (marked !== undefined && marked <= cutoff) {
      unread[key] = null
    }
  }
  return { acknowledgedAgentsByPaneKey: acknowledged, manuallyUnreadTurnsByPaneKey: unread }
}

// Desktop Agents-list read and clear for paired clients; the next worktree.ps already reflects them.
export const AGENT_ACTIVITY_METHODS = [
  defineMethod({
    name: 'agentActivity.setRead',
    permission: 'workspace',
    share: 'not-shared',
    params: AgentActivitySetReadParams,
    handler: (params, context) => {
      applyActivityMarks(context, (requestedAt, marks) =>
        // Read up to the turn the caller saw; the host clamps to its own clock either way.
        params.read
          ? windowlessReadPatch(
              params.paneKeys,
              Math.min(params.upToTimestamp ?? requestedAt, requestedAt),
              marks
            )
          : null
      )
      return { applied: true }
    }
  }),
  defineMethod({
    name: 'agentActivity.clear',
    permission: 'workspace',
    share: 'not-shared',
    params: AgentActivityClearParams,
    handler: (params, context) => {
      applyActivityMarks(context, (requestedAt, marks) => ({
        // Keep any newer cutoff.
        activityClearedAtByPaneKey: Object.fromEntries(
          params.paneKeys
            .filter((key) => (marks.activityClearedAtByPaneKey[key] ?? 0) < requestedAt)
            .map((key) => [key, requestedAt])
        )
      }))
      return { applied: true }
    }
  }),
  // Every device's Activity marks live on the host that runs the agents; devices send per-key changes.
  defineMethod({
    name: AGENT_ACTIVITY_MARK_METHOD,
    permission: 'workspace',
    share: 'not-shared',
    params: AgentActivityMarkParams,
    handler: (params, context) => callerActivityMarks(context).apply(params.patch)
  }),
  defineMethod({
    name: AGENT_ACTIVITY_MARKS_METHOD,
    permission: 'workspace',
    share: 'not-shared',
    params: AgentActivityMarksParams,
    handler: (params, context): AgentActivityMarksResult =>
      callerActivityMarks(context).readSince(params.epoch, params.sinceRevision)
  }),
  // Paired desktops nest this host's workers by these; their own graph reply knows only their own Dispatches.
  defineMethod({
    name: AGENT_ACTIVITY_ORCHESTRATION_METHOD,
    permission: 'workspace',
    share: 'not-shared',
    params: AgentActivityOrchestrationParams,
    handler: async (params, { runtime }): Promise<AgentActivityOrchestrationResult> =>
      runtime.readAgentOrchestrationSince(params.sinceRevision)
  })
]
