import type {
  AgentSessionOutputRate,
  AgentSessionStatusEvent
} from '../../../../../shared/agent-session/agent-session-wire'
import { createStructuredAgentSessionStatusDispatch } from './structured-agent-session-status-dispatch'
export function createSessionOutputRateStore() {
  const rates = new Map<string, AgentSessionOutputRate>()
  const rateDispatch = createStructuredAgentSessionStatusDispatch()
  const clearRates = (): void => {
    if (!rates.size) {
      return
    }
    const ids = [...rates.keys()]
    rates.clear()
    rateDispatch.emit(ids)
  }
  return {
    subscribeSession: rateDispatch.subscribeSession,
    read: (id: string) => rates.get(id) ?? null,
    clearRates,
    remove(id: string) {
      if (rates.delete(id)) {
        rateDispatch.emit([id])
      }
    },
    apply(event: Extract<AgentSessionStatusEvent, { type: 'outputRate' }>) {
      const { sessionId, rate } = event
      if (typeof sessionId !== 'string') {
        return
      }
      if (
        rate &&
        Number.isFinite(rate.tokensPerSecond) &&
        rate.tokensPerSecond > 0 &&
        typeof rate.approximate === 'boolean' &&
        (rate.phase === 'live' || rate.phase === 'average')
      ) {
        rates.set(sessionId, rate)
      } else {
        rates.delete(sessionId)
      }
      rateDispatch.emit([sessionId])
    }
  }
}
