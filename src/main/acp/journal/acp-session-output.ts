import { spellProviderTimelineKey } from '../../native-chat/agent-session-timeline/provider-timeline-identity'
import type { AcpTextDrop } from '../timeline/acp-turn-messages'
import type { AcpStructuredLaneDeps } from './acp-structured-lane'
import type { ProviderTimelineEvent } from '../../native-chat/agent-session-timeline/provider-timeline-event'
export function observeAcpOutput(
  deps: Pick<AcpStructuredLaneDeps, 'agent' | 'providerSessionId' | 'sink'>,
  turn: string | null,
  event: ProviderTimelineEvent
): void {
  if (deps.agent !== 'antigravity') {
    return
  }
  if (event.type === 'turn.end' && event.turn && event.outputTokens !== undefined) {
    const id = spellProviderTimelineKey(deps.providerSessionId, {
      source: 'provider',
      value: event.turn
    })
    deps.sink.observeOutput?.(id, '', event.outputTokens)
  }
  if (
    turn &&
    'join' in event &&
    event.join?.thread === deps.providerSessionId &&
    !('producer' in event && event.producer)
  ) {
    if (
      event.type === 'input.accepted' &&
      event.join.turn &&
      spellProviderTimelineKey(deps.providerSessionId, {
        source: 'provider',
        value: event.join.turn
      }) === turn
    ) {
      deps.sink.observeOutput?.(turn, '', 'start')
    } else if (event.type === 'text.delta' && event.text) {
      deps.sink.observeOutput?.(turn, event.text)
    } else if (
      event.type === 'request.open' ||
      (event.type === 'item.open' && event.body.kind === 'tool-call')
    ) {
      deps.sink.observeOutput?.(turn, '')
    }
  }
}

export function reportTextDrop(
  deps: AcpStructuredLaneDeps,
  logger: AcpStructuredLaneDeps['logger'],
  drop: AcpTextDrop
): void {
  logger.warn('ACP text chunk rejected by its message stream', {
    scope: `acp-text-${drop.reason}`,
    sessionId: deps.sessionId,
    providerSessionId: deps.providerSessionId,
    agent: deps.agent,
    generation: deps.generation,
    ...drop
  })
}
