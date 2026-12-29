import { useCallback, useEffect, useRef } from 'react'
import { useShallow } from '@/store/shallow'
import { useAppStore } from '../../../store'
import {
  onQueuedRestartPaneBound,
  selectReadyAccountRestartPtyIds
} from './pane-account-restart-readiness'
import { verifyCodexBulkRestartConsentAtClaim } from './codex-bulk-restart-claim'
import {
  checkCodexClaimHost,
  codexConsentDueHostCheck,
  type CodexClaimHostCheck
} from './codex-claim-host-check'
import type { CodexRestartConsent } from '@/store/terminals/terminal-contracts'
import type { TerminalPaneCloseController } from '../layout/close/use-terminal-pane-close-actions'
import type { usePaneProcessRestart } from '../process-exit/use-pane-process-restart'
import type { usePaneAccountRestartStartup } from './use-pane-account-restart-startup'

/** A host's answer, with what held focus when it was asked. */
type CheckedClaim = CodexClaimHostCheck & { focused: Element | null }

export function useReadyPaneAccountRestarts({
  consumePendingPaneAccountRestart,
  managerRef,
  paneTransportsRef,
  tabId,
  worktreeId,
  buildAccountRestartStartup,
  handleRestartPane,
  panePtyLayoutBindings
}: Pick<
  TerminalPaneCloseController,
  'consumePendingPaneAccountRestart' | 'managerRef' | 'paneTransportsRef' | 'tabId' | 'worktreeId'
> & {
  buildAccountRestartStartup: ReturnType<
    typeof usePaneAccountRestartStartup
  >['buildAccountRestartStartup']
  handleRestartPane: ReturnType<typeof usePaneProcessRestart>['handleRestartPane']
  panePtyLayoutBindings: TerminalPaneCloseController['savedLayout']['ptyIdsByLeafId']
}) {
  // Why primitive ids: another tab's queued restart stays shallow-equal and skips this pane.
  const queuedRestartPtyIds = useAppStore(
    useShallow((state) => selectReadyAccountRestartPtyIds(state, tabId))
  )
  const consentsAsked = useRef(new WeakSet<CodexRestartConsent>())
  const resumeAfterHostCheck = useRef<((checked: CheckedClaim) => void) | null>(null)
  const runQueuedAccountRestarts = useCallback(
    (checked?: CheckedClaim) => {
      const manager = managerRef.current
      const storeState = useAppStore.getState()
      const ready = selectReadyAccountRestartPtyIds(storeState, tabId)
      if (!manager || ready.length === 0) {
        return
      }
      const tab = storeState.tabsByWorktree[worktreeId]?.find((candidate) => candidate.id === tabId)
      for (const pane of manager.getPanes()) {
        const ptyId = paneTransportsRef.current.get(pane.id)?.getPtyId()
        if (!ptyId || !ready.includes(ptyId)) {
          continue
        }
        let focusOnRestart = true
        const currentState = useAppStore.getState()
        if (currentState.pendingPaneAccountRestarts[ptyId] === 'codex') {
          const consent = codexConsentDueHostCheck(currentState, ptyId)
          const hostCheck = consent && checked?.consent === consent ? checked : undefined
          const verification = verifyCodexBulkRestartConsentAtClaim(
            currentState,
            {
              ptyId,
              worktreeId,
              tabId,
              leafId: pane.leafId,
              startupCwd: tab?.startupCwd ?? null,
              shellOverride: tab?.shellOverride
            },
            hostCheck
          )
          if (!verification.allowed) {
            currentState.reopenCodexRestartPrompt(ptyId)
            continue
          }
          if (consent && !hostCheck) {
            if (!consentsAsked.current.has(consent)) {
              consentsAsked.current.add(consent)
              const focused = document.activeElement
              void checkCodexClaimHost(currentState, consent, worktreeId).then((answer) => {
                consentsAsked.current.delete(consent)
                resumeAfterHostCheck.current?.({ ...answer, focused })
              })
            }
            continue
          }
          // The user can move on while the host answers.
          focusOnRestart =
            verification.focusOnRestart &&
            (!hostCheck || hostCheck.focused === document.activeElement)
        }
        const agent = consumePendingPaneAccountRestart(ptyId)
        const startup = agent ? buildAccountRestartStartup(agent, pane.leafId) : null
        if (agent && startup) {
          // Why: bulk/Claude switches restart many panes at once; only the clicked Codex pane steals focus.
          handleRestartPane(pane.id, startup, { focus: agent === 'codex' && focusOnRestart })
        }
      }
    },
    [
      buildAccountRestartStartup,
      consumePendingPaneAccountRestart,
      handleRestartPane,
      managerRef,
      paneTransportsRef,
      tabId,
      worktreeId
    ]
  )
  // Null once unmounted: the background executor asks for itself.
  useEffect(() => {
    resumeAfterHostCheck.current = runQueuedAccountRestarts
    return () => {
      resumeAfterHostCheck.current = null
    }
  }, [runQueuedAccountRestarts])
  useEffect(() => {
    runQueuedAccountRestarts()
  }, [panePtyLayoutBindings, queuedRestartPtyIds, runQueuedAccountRestarts])
  // Why a microtask: the bind fires inside the connection handler, which must finish before a restart replaces it.
  useEffect(
    () => onQueuedRestartPaneBound(tabId, () => queueMicrotask(() => runQueuedAccountRestarts())),
    [runQueuedAccountRestarts, tabId]
  )
}
