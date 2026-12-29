import type { TerminalPaneCloseTarget } from './terminal-pane-close-admission'

/** After main’s last-pane refusal, close the tab if pending closes leave only this pane; otherwise close locally to handle lagging main state; leave a gone or restarted pane alone. */
export function closeAfterLastPaneRefusal(
  target: TerminalPaneCloseTarget,
  closeTab: () => void,
  closePaneAsToday: (paneId: number) => void
): void {
  if (!target.isCurrent()) {
    return
  }
  if (target.isLastPane()) {
    closeTab()
  } else {
    closePaneAsToday(target.paneId)
  }
}
