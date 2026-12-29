import { inspectRuntimeTerminalProcess } from '@/runtime/hosted-terminals/inspection/runtime-terminal-process-inspection'
import { isRemoteRuntimePtyId } from '../../../../../../shared/remote-runtime/remote-runtime-pty-id'
import { withTimeout } from '../../../../../../shared/concurrency/promise-timeout-fallback'
import { isTerminalForegroundObservation } from '../../../../../../shared/terminal/pty/lifecycle/terminal-foreground-observation'

// A slower read proves nothing; waiting on it would hold the prompt while the user types in the composer.
const EXITED_AGENT_CHECK_TIMEOUT_MS = 500

/** Only a host that proves nothing but a shell is in front shows the agent exited; a slow or unverifiable read is no proof. */
export async function shellReplacedAgentInPty(ptyId: string): Promise<boolean> {
  return await withTimeout(readShellInFront(ptyId), EXITED_AGENT_CHECK_TIMEOUT_MS, false)
}

async function readShellInFront(ptyId: string): Promise<boolean> {
  try {
    // Why: remote runtimes expose no foregroundOnly read; newer ones prove an idle shell, older ones answer nothing.
    if (isRemoteRuntimePtyId(ptyId)) {
      return (await inspectRuntimeTerminalProcess(ptyId)).idleShellProven === true
    }
    const { foregroundObservation: observation } = await inspectRuntimeTerminalProcess(ptyId, {
      foregroundOnly: true
    })
    return observation?.verdict === 'observed' && observation.foregroundKind === 'shell'
  } catch {
    return false
  }
}

export type RendererPtyForegroundVerdict = 'non-shell' | 'shell' | 'unknown'

/** Fresh foreground-group read: returns 'non-shell', 'shell', or 'unknown' on remote, unverifiable, or error. */
export async function observeAgentForegroundInPty(
  ptyId: string
): Promise<RendererPtyForegroundVerdict> {
  // Why: remote runtimes do not expose foregroundOnly, so a fresh foreground group cannot be proven here.
  if (isRemoteRuntimePtyId(ptyId)) {
    return 'unknown'
  }
  try {
    const { foregroundObservation: observation } = await inspectRuntimeTerminalProcess(ptyId, {
      foregroundOnly: true
    })
    if (
      !isTerminalForegroundObservation(observation) ||
      observation.ptyId !== ptyId ||
      observation.verdict !== 'observed'
    ) {
      return 'unknown'
    }
    return observation.foregroundKind
  } catch {
    return 'unknown'
  }
}
