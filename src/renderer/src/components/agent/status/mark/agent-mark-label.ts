import type { Translate } from '@/i18n/use-translate'
import type { AgentDotState } from '../../../../../../shared/agent-dot-state'
import type { AgentMarkKind } from './agent-mark'

/** A mark in words; a question names who has to answer it. */
export function agentMarkLabel(
  mark: AgentMarkKind,
  t: Translate,
  asks: 'person' | 'coordinator' = 'person'
): string {
  switch (mark) {
    case 'running':
      return t('sidebar.cardSlot.working', 'Working')
    case 'command':
      return t('components.agentMark.command', 'Command running')
    case 'question':
      return asks === 'coordinator'
        ? t('components.native-chat.workerDock.coordinator', 'Waiting on coordinator')
        : t('components.native-chat.workerDock.needsYou', 'Waiting on you')
    case 'failed':
      return t('components.native-chat.workerDock.failed', 'Failed')
    case 'stopped':
      return t('components.agentMark.stopped', 'Stopped')
    case 'idle':
      return t('components.native-chat.workerDock.idle', 'Idle')
    case 'done':
      return t('components.agentMark.done', 'Done')
  }
}

/** The words for a mark that knows more than the session's own state; null where that state already says it. */
export function agentMarkCorrection(
  mark: AgentMarkKind | null,
  state: AgentDotState,
  t: Translate
): string | null {
  if (mark === 'command') {
    return agentMarkLabel(mark, t)
  }
  const atWork = state === 'working' || state === 'monitoring'
  if (mark === 'question' && (atWork || state === 'done' || state === 'idle')) {
    return agentMarkLabel(mark, t, 'coordinator')
  }
  return state === 'done' && (mark === 'idle' || mark === 'failed') ? agentMarkLabel(mark, t) : null
}
