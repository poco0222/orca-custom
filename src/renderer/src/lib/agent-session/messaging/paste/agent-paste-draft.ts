import type { TuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent'
import type { TerminalInputKind } from '../../../../../../shared/terminal/input/terminal-input-kind'
import { TUI_AGENT_CONFIG } from '../../../../../../shared/agent-launch/catalog/tui-agent-config'
import { AGENT_PROMPT_POST_PASTE_SUBMIT_DELAY_MS } from '../../../../../../shared/agent-launch/startup/agent-prompt-injection'
import { resolveDraftPasteReadyTimeoutMs } from '../../../../../../shared/agent-launch/startup/readiness/draft-paste-ready-timeout'
import { resolvePasteReadySignal } from '../../../../../../shared/agent-launch/startup/readiness/draft-paste-ready-scanner'
import { useAppStore } from '@/store/index'
import { sendRuntimePtyInputVerified } from '@/runtime/hosted-terminals/input/runtime-terminal-verified-input'
import '@/components/terminal-pane/input/paste/terminal-bracketed-paste'
import '../../../../../../shared/terminal/input/terminal-bracketed-paste-text'
import { runTerminalPtyInputTransaction } from '@/components/terminal-pane/input/paste/terminal-pty-input-transaction'
import { waitForAgentOnPty } from './agent-ready-wait'
import { sendAgentDraftPasteContentNow } from './agent-draft-paste-content'
import { agentDeliversDraftViaNativePrefill } from './agent-native-draft-prefill'
import { waitForAgentDraftInputReady } from './agent-draft-readiness'
import { shellReplacedAgentInPty } from './agent-exited-shell-check'
import { evaluateLaunchDraftBeforePaste } from './agent-launch-draft-hook'

// Bracketed paste keeps prompt insertion atomic; callers separately choose whether to submit with Enter.

// Budget PTY creation and composer readiness separately: slow spawn must neither consume composer grace nor delay failed-launch reporting (STA-3367).
const PTY_SPAWN_TIMEOUT_MS = 8000
// How long a terminal whose composer was never seen may take to show the agent's process.
const AGENT_PROCESS_WAIT_MS = 1000

/** Paste after DECSET 2004 plus the agent’s composer signal/quiet window. Drafts stay editable unless submit appends Enter; false means no paste. timeoutMs controls readiness only, and onTimeout reports missing readiness. */
export async function pasteDraftWhenAgentReady(args: {
  tabId: string
  content: string
  agent?: TuiAgent
  submit?: boolean
  forcePaste?: boolean
  timeoutMs?: number
  onTimeout?: () => void
  /** A shell replaced the agent before the paste, or before Enter; the prompt was not submitted. */
  onAgentExited?: () => void
  onUnconfirmedDelivery?: () => void
  /** The launch pane's PTY once its spawn says the agent started there; null when it didn't. */
  launchPty?: Promise<string | null>
  beforePaste?: () => boolean
}): Promise<boolean> {
  const { tabId, content, agent, submit, forcePaste, timeoutMs, onTimeout, onUnconfirmedDelivery } =
    args

  const agentConfig = agent ? TUI_AGENT_CONFIG[agent] : null

  // Native-prefill agents already received the draft; skip redundant paste unless explicitly forced.
  if (agentDeliversDraftViaNativePrefill(agent, forcePaste)) {
    return false
  }

  const readySignal = resolvePasteReadySignal(agentConfig, submit === true)
  const readinessTimeoutMs = resolveDraftPasteReadyTimeoutMs(agent, timeoutMs)
  const readinessResult = waitForAgentDraftInputReadyOnTab({
    tabId,
    spawnTimeoutMs: PTY_SPAWN_TIMEOUT_MS,
    readinessTimeoutMs,
    readySignal,
    ...(args.launchPty ? { launchPty: args.launchPty } : {})
  })
  // Why: a pane that didn't start is the caller's own outcome to report, not a readiness timeout.
  if (args.launchPty && !(await args.launchPty)) {
    return false
  }
  const readiness = await readinessResult
  if (!readiness) {
    onTimeout?.()
    return false
  }

  // Only the target's own process stands in for an unseen composer; Codex may still own a startup dialog.
  if (!readiness.ready && !(await agentRunsWithoutSeenComposer(readiness.ptyId, agent))) {
    onTimeout?.()
    return false
  }

  return await sendBracketedPasteToAgent({
    ptyId: readiness.ptyId,
    content,
    submit: submit === true,
    agent,
    inputKind: 'launch',
    beforePaste: args.beforePaste,
    onAgentExited: args.onAgentExited,
    // Process existence does not prove composer readiness; report blind writes separately (#22479).
    onUnconfirmedDelivery: readiness.ready ? undefined : onUnconfirmedDelivery
  })
}

export async function pasteDraftToAgentPtyWhenReady(args: {
  ptyId: string
  content: string
  agent?: TuiAgent
  submit?: boolean
  forcePaste?: boolean
  timeoutMs?: number
  onTimeout?: () => void
  /** A shell replaced the agent before the paste, or before Enter; the prompt was not submitted. */
  onAgentExited?: () => void
  onUnconfirmedDelivery?: () => void
  /** Last check after readiness; false drops the paste. */
  beforePaste?: () => Promise<boolean>
}): Promise<boolean> {
  const { ptyId, content, agent, submit, forcePaste, timeoutMs, onTimeout, onUnconfirmedDelivery } =
    args
  const agentConfig = agent ? TUI_AGENT_CONFIG[agent] : null

  if (agentDeliversDraftViaNativePrefill(agent, forcePaste)) {
    return false
  }

  const readySignal = resolvePasteReadySignal(agentConfig, submit === true)
  const budget = resolveDraftPasteReadyTimeoutMs(agent, timeoutMs)
  const ready = await waitForAgentDraftInputReady(ptyId, budget, readySignal)
  if (!ready && !(await agentRunsWithoutSeenComposer(ptyId, agent))) {
    onTimeout?.()
    return false
  }
  if (args.beforePaste && !(await args.beforePaste())) {
    return false
  }

  return await sendBracketedPasteToAgent({
    ptyId,
    content,
    submit: submit === true,
    agent,
    inputKind: 'launch',
    beforePaste: args.beforePaste,
    onAgentExited: args.onAgentExited,
    onUnconfirmedDelivery: ready ? undefined : onUnconfirmedDelivery
  })
}

async function agentRunsWithoutSeenComposer(
  ptyId: string,
  agent: TuiAgent | undefined
): Promise<boolean> {
  return (
    agent !== undefined &&
    agent !== 'codex' &&
    (await waitForAgentOnPty(ptyId, agent, AGENT_PROCESS_WAIT_MS))
  )
}

export async function submitPromptToAgentPty(args: {
  tabId: string
  ptyId: string
  content: string
}): Promise<boolean> {
  return await sendBracketedPasteToAgent({
    ptyId: args.ptyId,
    content: args.content,
    submit: true,
    inputKind: 'driving'
  })
}

export async function sendBracketedPasteToRunningAgent(args: {
  ptyId: string
  content: string
}): Promise<boolean> {
  return await sendBracketedPasteToAgent({ ...args, submit: true, inputKind: 'driving' })
}

async function sendBracketedPasteToAgent(args: {
  ptyId: string
  content: string
  submit: boolean
  agent?: TuiAgent
  inputKind: TerminalInputKind
  beforePaste?: () => boolean | Promise<boolean>
  onAgentExited?: () => void
  onUnconfirmedDelivery?: () => void
}): Promise<boolean> {
  const { ptyId, agent, inputKind } = args
  // Composer bytes and cached process names outlive the CLI, so each launch write rereads what is in front.
  const agentExited = async (): Promise<boolean> =>
    inputKind === 'launch' && (await shellReplacedAgentInPty(ptyId))
  const submitRetryDelayMs = agent ? TUI_AGENT_CONFIG[agent]?.submitRetryDelayMs : undefined
  try {
    // Keep paste, Enter and retry under one PTY lock or another paste could submit a half-written prompt.
    return await runTerminalPtyInputTransaction(ptyId, async () => {
      if ((await args.beforePaste?.()) === false) {
        return false
      }
      const evaluated = await evaluateLaunchDraftBeforePaste(args)
      const confirmSubmit = evaluated.allowed ? evaluated.confirmSubmit : undefined
      // The hook's own Enter check already proved the foreground.
      if (!confirmSubmit && (await agentExited())) {
        args.onAgentExited?.()
        return false
      }
      // The foreground read took time; the caller may have cancelled since.
      if (!evaluated.allowed || (await args.beforePaste?.()) === false) {
        return false
      }
      args.onUnconfirmedDelivery?.()
      const pasted = await sendAgentDraftPasteContentNow(ptyId, evaluated.text, inputKind)
      if (!pasted || !evaluated.submit) {
        return pasted
      }

      // Defer Enter to the next turn so Claude processes bracketed-paste termination before submission.
      await new Promise<void>((resolve) =>
        window.setTimeout(resolve, AGENT_PROMPT_POST_PASTE_SUBMIT_DELAY_MS)
      )
      if (confirmSubmit) {
        if (!(await confirmSubmit())) {
          return pasted
        }
      } else if (await agentExited()) {
        args.onAgentExited?.()
        return false
      }
      const submitted = await sendRuntimePtyInputVerified(ptyId, '\r', inputKind)

      if (submitRetryDelayMs !== undefined) {
        // Some composers render before accepting Enter; retry best-effort without downgrading the first submission verdict.
        await new Promise<void>((resolve) => window.setTimeout(resolve, submitRetryDelayMs))
        if (confirmSubmit ? !(await confirmSubmit()) : await agentExited()) {
          return submitted
        }
        try {
          await sendRuntimePtyInputVerified(ptyId, '\r', inputKind)
        } catch {
          // Why: a rejected retry leaves the first Enter's verdict untouched.
        }
      }

      return submitted
    })
  } catch {
    return false
  }
}

function waitForAgentDraftInputReadyOnTab(args: {
  tabId: string
  spawnTimeoutMs: number
  readinessTimeoutMs: number
  readySignal: Parameters<typeof waitForAgentDraftInputReady>[2]
  launchPty?: Promise<string | null>
}): Promise<{ ptyId: string; ready: boolean } | null> {
  return new Promise((resolve) => {
    const readinessByPtyId = new Map<string, Promise<boolean>>()
    let settled = false
    let spawnTimer: number | null = null
    let unsubscribeStore: (() => void) | null = null
    const finish = (result: { ptyId: string; ready: boolean } | null): void => {
      if (settled) {
        return
      }
      settled = true
      if (spawnTimer !== null) {
        window.clearTimeout(spawnTimer)
      }
      unsubscribeStore?.()
      resolve(result)
    }
    const watchPty = (ptyId: string): Promise<boolean> => {
      const existing = readinessByPtyId.get(ptyId)
      if (existing) {
        return existing
      }
      const readiness = waitForAgentDraftInputReady(
        ptyId,
        args.readinessTimeoutMs,
        args.readySignal
      )
      readinessByPtyId.set(ptyId, readiness)
      return readiness
    }
    const deliverPty = (ptyId: string): void => {
      if (settled) {
        return
      }
      if (spawnTimer !== null) {
        window.clearTimeout(spawnTimer)
      }
      unsubscribeStore?.()
      void watchPty(ptyId).then((ready) => finish({ ptyId, ready }))
    }
    const bindFromState = (state: ReturnType<typeof useAppStore.getState>): void => {
      const ptyIds = state.ptyIdsByTabId[args.tabId] ?? []
      if (args.launchPty) {
        // Each pane's readiness attaches before its primary handler drains startup bytes.
        for (const ptyId of ptyIds) {
          watchPty(ptyId)
        }
      } else if (ptyIds[0]) {
        deliverPty(ptyIds[0])
      }
    }
    if (args.launchPty) {
      void args.launchPty.then((ptyId) => (ptyId ? deliverPty(ptyId) : finish(null)))
    } else {
      spawnTimer = window.setTimeout(() => finish(null), args.spawnTimeoutMs)
    }
    unsubscribeStore = useAppStore.subscribe(bindFromState)
    bindFromState(useAppStore.getState())
  })
}
