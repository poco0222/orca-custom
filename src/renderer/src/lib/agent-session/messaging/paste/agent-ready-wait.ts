import type { TuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent'
import {
  isAgentForegroundProcess,
  isAgentForegroundWrapperProcess
} from '../../../../../../shared/agent-status/process/agent-process-recognition'
import { withTimeout } from '../../../../../../shared/concurrency/promise-timeout-fallback'
import { inspectRuntimeTerminalProcess } from '@/runtime/hosted-terminals/inspection/runtime-terminal-process-inspection'

const POLL_INTERVAL_MS = 120
// A read slower than this no longer describes the terminal the prompt would reach.
const FOREGROUND_READ_TIMEOUT_MS = 2000

/** Whether this terminal's own foreground process is `agent`; titles prove nothing, they outlive it. */
export async function agentHoldsPty(
  ptyId: string,
  agent: TuiAgent,
  acceptWrapper: boolean
): Promise<boolean> {
  try {
    const process = await inspectRuntimeTerminalProcess(ptyId)
    const foreground = process.foregroundProcess?.toLowerCase() ?? ''
    // Wrapped agents may expose only python/node comm locally or over SSH; require a known wrapper plus a live child.
    return (
      isAgentForegroundProcess(foreground, agent) ||
      (acceptWrapper &&
        isAgentForegroundWrapperProcess(foreground) &&
        process.hasChildProcesses === true)
    )
  } catch {
    // Transient PTY inspection failures prove nothing.
    return false
  }
}

/** Polls until `agentHoldsPty`; the first read may outlast `timeoutMs`, so a slow host still answers. */
export async function waitForAgentOnPty(
  ptyId: string,
  agent: TuiAgent,
  timeoutMs: number
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  do {
    if (await withTimeout(agentHoldsPty(ptyId, agent, true), FOREGROUND_READ_TIMEOUT_MS, false)) {
      return true
    }
    await new Promise<void>((resolve) => window.setTimeout(resolve, POLL_INTERVAL_MS))
  } while (Date.now() < deadline)
  return false
}
