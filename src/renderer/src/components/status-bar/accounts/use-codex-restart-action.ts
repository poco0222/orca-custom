import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { collectCodexSelectionRestartGroup } from '@/components/terminal-pane/account-restart/codex-bulk-restart-group'
import {
  collectCodexIdleCandidateAttention,
  evaluateCodexBulkRestartPlan,
  freezeCodexBulkRestartSnapshot,
  type FrozenCodexBulkRestartSnapshot
} from '@/components/terminal-pane/account-restart/codex-bulk-restart-scope'
import {
  queueValidatedCodexBulkRestarts,
  revalidateFrozenCodexBulkRestart
} from '@/components/terminal-pane/account-restart/codex-bulk-restart-execution'
import { getCodexAccountSwitchLaneMatcher } from '@/lib/agent-session/accounts/codex-pane-selection-lane'
import { useAppStore } from '@/store/index'
import { useShallow } from '@/store/shallow'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  codexDestinationAccountKey,
  selectCodexRestartScopeCounts,
  type CodexRestartSelectionScope
} from './codex-restart-status-summary'
import type { CodexStatusSwitchTarget } from './status-bar-runtime-targets'

/** The panes an account switch in this menu would mark, limited to the account it now shows. */
function useCodexRestartScope(
  owner: RuntimeClientTarget,
  selected: CodexStatusSwitchTarget | undefined
): CodexRestartSelectionScope | null {
  const environmentId = owner.kind === 'environment' ? owner.environmentId : null
  const accountId = selected?.id
  const runtime = selected?.runtimeTarget.runtime
  const wslDistro = selected?.runtimeTarget.wslDistro ?? null
  return useMemo(
    () =>
      accountId === undefined || runtime === undefined
        ? null
        : {
            isLaneInScope: getCodexAccountSwitchLaneMatcher({
              owner: environmentId ? { kind: 'environment', environmentId } : { kind: 'local' },
              target: { runtime, wslDistro },
              clearsEveryWslDistro: accountId === null
            }),
            destinationKey: codexDestinationAccountKey({
              nextAccountId: accountId,
              nextAccountLabel: ''
            })
          },
    [accountId, environmentId, runtime, wslDistro]
  )
}

/** Restarts the sessions this menu's account switch left behind, asking first when one could lose work. */
export function useCodexRestartAction(args: {
  owner: RuntimeClientTarget
  /** The account the menu shows as active; undefined until its host lists one. */
  selected: CodexStatusSwitchTarget | undefined
  /** Restarting onto a login that needs signing in again would break the sessions. */
  blocked: boolean
}) {
  const scope = useCodexRestartScope(args.owner, args.blocked ? undefined : args.selected)
  const { sessionCount, worktreeCount } = useAppStoreFields(
    ['codexRestartNoticeByPtyId', 'tabsByWorktree', 'ptyIdsByTabId'],
    useShallow((state) => selectCodexRestartScopeCounts(state, scope))
  )
  const [checking, setChecking] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [snapshot, setSnapshot] = useState<FrozenCodexBulkRestartSnapshot | null>(null)
  const checkRunRef = useRef(0)
  const confirmRunRef = useRef(0)

  const cancelCheck = useCallback((): void => {
    checkRunRef.current += 1
    setChecking(false)
  }, [])
  const cancelConfirmation = useCallback((): void => {
    confirmRunRef.current += 1
    setConfirming(false)
    setSnapshot(null)
  }, [])

  // The check answers for one host and account; the open question carries its own.
  useLayoutEffect(() => cancelCheck, [cancelCheck, scope])
  useLayoutEffect(() => cancelConfirmation, [args.blocked, cancelConfirmation])

  const requestRestart = async (): Promise<void> => {
    const state = useAppStore.getState()
    const group = scope && collectCodexSelectionRestartGroup(state, scope)
    if (!scope || !group || checking) {
      return
    }
    const run = ++checkRunRef.current
    setChecking(true)
    const hostAttention = await collectCodexIdleCandidateAttention(
      state,
      freezeCodexBulkRestartSnapshot(null, evaluateCodexBulkRestartPlan(state, group)).candidates
    )
    if (checkRunRef.current !== run) {
      return
    }
    setChecking(false)
    const latest = useAppStore.getState()
    const latestGroup = collectCodexSelectionRestartGroup(latest, scope)
    if (!latestGroup) {
      return
    }
    const plan = evaluateCodexBulkRestartPlan(latest, latestGroup, hostAttention)
    const checked = freezeCodexBulkRestartSnapshot(null, plan)
    if (plan.hasRisk) {
      setSnapshot(checked)
      return
    }
    queueRestarts(checked, checked.candidates)
  }

  const confirmRestart = async (): Promise<void> => {
    if (!snapshot || confirming) {
      return
    }
    const run = ++confirmRunRef.current
    setConfirming(true)
    const hostAttention = await collectCodexIdleCandidateAttention(
      useAppStore.getState(),
      snapshot.candidates
    )
    if (confirmRunRef.current !== run) {
      return
    }
    setConfirming(false)
    const result = revalidateFrozenCodexBulkRestart(useAppStore.getState(), snapshot, hostAttention)
    if (result.kind === 'renew-consent') {
      setSnapshot(result.updatedSnapshot)
      return
    }
    setSnapshot(null)
    if (result.kind === 'ready') {
      queueRestarts(snapshot, result.survivors)
    }
  }

  return {
    sessionCount,
    worktreeCount,
    checking,
    confirming,
    snapshot,
    cancelCheck,
    cancelConfirmation,
    confirmRestart,
    requestRestart
  }
}

function queueRestarts(
  { originPtyId, destinationAccount }: FrozenCodexBulkRestartSnapshot,
  survivors: FrozenCodexBulkRestartSnapshot['candidates']
): void {
  queueValidatedCodexBulkRestarts(useAppStore.getState(), {
    originPtyId,
    destinationAccount,
    survivors
  })
}
