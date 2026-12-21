import type { Terminal } from '@xterm/xterm'
import { useAppStore } from '@/store/index'
import {
  stripAnsiEscapeSequences,
  TERMINAL_CONTROL_CHARACTER_PATTERN
} from '../../../../../shared/terminal/protocol/escape/ansi-escape-sequences'
import { stripTerminalSelectionGutter } from '../../../../../shared/terminal/output/terminal-selection-gutter'

/**
 * The selection text every terminal clipboard path should write: screen cells
 * minus the left gutter the agent CLI painted them behind (#19770).
 */
export function readTerminalClipboardSelection(terminal: Pick<Terminal, 'getSelection'>): string {
  const selection = stripAnsiEscapeSequences(terminal.getSelection()).replace(
    TERMINAL_CONTROL_CHARACTER_PATTERN,
    ''
  )
  // Missing legacy settings retain the default trimming behavior.
  if (useAppStore.getState().settings?.terminalCopyTrimsGutter === false) {
    return selection
  }
  return stripTerminalSelectionGutter(selection)
}
