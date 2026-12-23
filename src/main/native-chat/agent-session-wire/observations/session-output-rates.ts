import type {
  AgentSessionStatusEvent,
  AgentSessionOutputRate,
  AgentSessionStatusSummary
} from '../../../../shared/agent-session/agent-session-wire'

type RateEvent = Extract<AgentSessionStatusEvent, { type: 'outputRate' }>
type Sample = { at: number; tokens: number }
type Meter = {
  agent: AgentSessionStatusSummary['agent']
  turn: string
  model: string | undefined
  window: Sample[]
  tokens: number
  duration: number
  sentAt: number
  rate: AgentSessionOutputRate | null
  timer?: ReturnType<typeof setTimeout>
}

const WINDOW = 3000
const GAP = 1500
const MIN_SPAN = 250

// No provider supplies token counts aligned to these visible deltas.
function estimate(text: string): number {
  let tokens = 0
  for (const char of text) {
    tokens += char.charCodeAt(0) < 128 ? 0.25 : 1
  }
  return tokens
}

export class SessionOutputRates {
  private readonly meters = new Map<string, Meter>()
  constructor(
    private readonly emit: (event: RateEvent) => void,
    private readonly now = () => performance.now()
  ) {}

  observe(
    sessionId: string,
    agent: Meter['agent'],
    model: Meter['model'],
    turn: string,
    text: string
  ): void {
    if (!text) {
      return
    }
    const at = this.now()
    let meter = this.meters.get(sessionId)
    if (!meter || meter.turn !== turn || meter.model !== model || meter.agent !== agent) {
      this.clear(sessionId)
      meter = {
        agent,
        turn,
        model,
        window: [],
        tokens: 0,
        duration: 0,
        sentAt: -Infinity,
        rate: null
      }
      this.meters.set(sessionId, meter)
    }
    const samples = meter.window
    const last = samples.at(-1)
    if (last && at - last.at >= GAP) {
      this.pause(sessionId)
    }
    const tokens = estimate(text)
    if (samples.length && last) {
      meter.duration += at - last.at
      meter.tokens += tokens
      if (last.at === at) {
        last.tokens += tokens
      } else {
        samples.push({ at, tokens })
      }
    } else {
      // The first chunk arrived after an unknown wait, so only time subsequent deltas.
      samples.push({ at, tokens: 0 })
    }
    while (samples.length > 1 && at - samples[0].at > WINDOW) {
      samples.shift()
    }
    const span = at - samples[0].at
    if (span >= MIN_SPAN && at - meter.sentAt >= 500) {
      meter.sentAt = at
      this.publish(
        sessionId,
        meter,
        'live',
        samples.slice(1).reduce((sum, s) => sum + s.tokens, 0),
        span
      )
    }
    clearTimeout(meter.timer)
    meter.timer = setTimeout(() => this.pause(sessionId), GAP)
    meter.timer.unref?.()
  }

  pause(sessionId: string): void {
    const meter = this.meters.get(sessionId)
    if (!meter?.window.length) {
      return
    }
    clearTimeout(meter.timer)
    meter.timer = undefined
    meter.window.length = 0
    meter.sentAt = -Infinity
    if (meter.duration >= MIN_SPAN) {
      this.publish(sessionId, meter, 'average', meter.tokens, meter.duration)
    }
  }

  clear(sessionId: string): void {
    const meter = this.meters.get(sessionId)
    if (!meter) {
      return
    }
    clearTimeout(meter.timer)
    this.meters.delete(sessionId)
    if (meter.rate) {
      this.emit({ type: 'outputRate', sessionId, agent: meter.agent, rate: null })
    }
  }

  replay(send: (event: RateEvent) => void): void {
    for (const [sessionId, { agent, rate }] of this.meters) {
      if (rate) {
        send({ type: 'outputRate', sessionId, agent, rate })
      }
    }
  }

  private publish(
    sessionId: string,
    meter: Meter,
    phase: AgentSessionOutputRate['phase'],
    tokens: number,
    ms: number
  ): void {
    meter.rate = { tokensPerSecond: (tokens * 1000) / ms, approximate: true, phase }
    this.emit({ type: 'outputRate', sessionId, agent: meter.agent, rate: meter.rate })
  }
}
