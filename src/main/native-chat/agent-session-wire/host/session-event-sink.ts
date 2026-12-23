import {
  createDeferredStructuredAgentSessionEventSink,
  type DeferredStructuredAgentSessionEventSink as Sink
} from '../journal-ingress/structured-agent-session-event-sink'
import type { StructuredAgentSessionLogger } from './structured-agent-session-logger'
import type { StructuredAgentSessionClientDelivery } from '../publication/subscribers/structured-agent-session-client-delivery'
export type SessionSignals = Pick<
  StructuredAgentSessionClientDelivery,
  'childWorkOpen' | 'drainChildWork'
> &
  Partial<Pick<StructuredAgentSessionClientDelivery, 'observeOutput'>>
export function mintSessionEventSink(
  sessionId: string,
  sinks: ReadonlyMap<string, Sink>,
  logger: StructuredAgentSessionLogger,
  onWorkChanged: () => void,
  onFailure: ((id: string, error: unknown) => void) | undefined,
  observeOutput: SessionSignals['observeOutput']
): Sink {
  const minted: Sink = createDeferredStructuredAgentSessionEventSink({
    sessionId,
    logger,
    onWorkChanged,
    onFailed: (error) => {
      // Attempt sinks cannot force down the session’s adopted provider.
      if (sinks.get(sessionId) === minted) {
        onFailure?.(sessionId, error)
      }
    }
  })
  minted.sink.observeOutput = (turn, text, response, waitMs) => {
    if (sinks.get(sessionId) === minted && minted.sink.journalHistory?.()) {
      observeOutput?.(sessionId, turn, text, response, waitMs)
    }
  }
  return minted
}
