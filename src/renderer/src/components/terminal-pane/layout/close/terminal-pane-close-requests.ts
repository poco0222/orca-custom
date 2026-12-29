import type { CloseTerminalDialogCopyKind } from './CloseTerminalDialog'
import type { TerminalPaneCloseTarget } from './terminal-pane-close-admission'

export type TerminalPaneClosePrompt = {
  requestId: number
  paneId: number
  copyKind: CloseTerminalDialogCopyKind
}

export type TerminalPaneCloseRequest = {
  target: TerminalPaneCloseTarget
  copyKind: () => CloseTerminalDialogCopyKind
  /** `prompted`: the user agreed to close this split pane, never the tab. */
  closePane: (prompted: boolean) => void
  /** The tab's own close, with its own pin and running-work prompts. */
  closeTab: () => void
}

type PendingRequest = TerminalPaneCloseRequest & {
  id: number
  decided: boolean
  /** Its host never answered, so opting out of prompts does not answer for it. */
  asksDespiteOptOut: boolean
}

/** As between queued tab prompts: a held Enter or double click must not answer the next one. */
const NEXT_PROMPT_GUARD_MS = 350

/** One tab's split-pane closes: one request per leaf, probed side by side, asked about one at a time. */
export function createTerminalPaneCloseRequests(
  showPrompt: (prompt: TerminalPaneClosePrompt | null) => void
) {
  const pendingByLeafId = new Map<string, PendingRequest>()
  let waiting: PendingRequest[] = []
  let shown: PendingRequest | null = null
  let nextId = 0
  let nextAnswerAllowedAt = 0
  let nextPromptTimer: ReturnType<typeof setTimeout> | undefined

  const settle = (request: PendingRequest): void => {
    if (pendingByLeafId.get(request.target.leafId) === request) {
      pendingByLeafId.delete(request.target.leafId)
    }
    waiting = waiting.filter((other) => other !== request)
  }

  const showNext = (replacesPrompt: boolean): void => {
    clearTimeout(nextPromptTimer)
    nextPromptTimer = undefined
    shown = null
    while (waiting[0] && !shown) {
      const next = waiting[0]
      if (!next.target.isCurrent()) {
        settle(next)
      } else if (!next.target.isLastPane()) {
        waiting = waiting.slice(1)
        shown = next
      } else if (replacesPrompt) {
        nextPromptTimer = setTimeout(() => showNext(false), NEXT_PROMPT_GUARD_MS)
        break
      } else {
        settle(next)
        next.closeTab()
      }
    }
    nextAnswerAllowedAt = shown && replacesPrompt ? Date.now() + NEXT_PROMPT_GUARD_MS : 0
    showPrompt(
      shown && { requestId: shown.id, paneId: shown.target.paneId, copyKind: shown.copyKind() }
    )
  }

  const closeIfCurrent = (request: PendingRequest, prompted: boolean): void => {
    settle(request)
    if (request.target.isCurrent()) {
      request.closePane(prompted)
    }
  }

  const takeAnswered = (requestId: number): PendingRequest | null => {
    if (shown?.id !== requestId || Date.now() < nextAnswerAllowedAt) {
      return null
    }
    const answered = shown
    shown = null
    settle(answered)
    return answered
  }

  const drop = (leafId: string): void => {
    const request = pendingByLeafId.get(leafId)
    if (!request) {
      return
    }
    settle(request)
    if (shown === request) {
      showNext(true)
    }
  }

  return {
    /** Null when the leaf's earlier request still stands and will answer for this one. */
    start: (request: TerminalPaneCloseRequest) => {
      const { leafId } = request.target
      if (pendingByLeafId.get(leafId)?.target.isCurrent()) {
        return null
      }
      drop(leafId)
      const pending: PendingRequest = {
        ...request,
        id: ++nextId,
        decided: false,
        asksDespiteOptOut: false
      }
      pendingByLeafId.set(leafId, pending)
      // Probe, timeout and errors race; only the first decides, and none after a drop or unmount.
      const decide = (act: () => void): void => {
        if (!pending.decided && pendingByLeafId.get(leafId) === pending) {
          pending.decided = true
          act()
        }
      }
      return {
        close: () => decide(() => closeIfCurrent(pending, false)),
        ask: (options?: { asksDespiteOptOut: boolean }) =>
          decide(() => {
            pending.asksDespiteOptOut = options?.asksDespiteOptOut ?? false
            waiting = [...waiting, pending]
            if (!shown && nextPromptTimer === undefined) {
              showNext(false)
            }
          })
      }
    },
    drop,
    /** `optOut` runs first, then also closes the panes whose prompts it makes unnecessary. */
    confirm: (requestId: number, optOut?: () => void): void => {
      const answered = takeAnswered(requestId)
      if (!answered) {
        return
      }
      try {
        optOut?.()
        closeIfCurrent(answered, true)
        if (optOut) {
          for (const request of waiting.filter((other) => !other.asksDespiteOptOut)) {
            closeIfCurrent(request, false)
          }
        }
      } finally {
        showNext(true)
      }
    },
    cancel: (requestId: number): void => {
      if (takeAnswered(requestId)) {
        showNext(true)
      }
    },
    dispose: (): void => {
      clearTimeout(nextPromptTimer)
      nextPromptTimer = undefined
      pendingByLeafId.clear()
      waiting = []
      shown = null
      showPrompt(null)
    }
  }
}
