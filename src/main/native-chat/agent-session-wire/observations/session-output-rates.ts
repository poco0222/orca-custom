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
  request: false | 'turn' | 'response'
  segmentTokens: number
  start: number
  tokens: number
  duration: number
  estimated: boolean
  sentAt: number
  rate: AgentSessionOutputRate | null
  timer?: ReturnType<typeof setTimeout>
}

const WINDOW = 3000
const GAP = 1500
const MIN_SPAN = 100
const MIN_DURATION = 500
const MAX_RESPONSE = 15 * 60 * 1000

function estimate(text: string): number {
  let tokens = 0
  for (const char of text) {
    tokens += char.charCodeAt(0) < 128 ? 0.25 : 1
  }
  return tokens
}

// Keep the interval straddling the window boundary, counting only its overlap.
function liveWindow(samples: Sample[], at: number): Sample {
  const cutoff = at - WINDOW
  while (samples.length > 1 && samples[1].at <= cutoff) {
    samples.shift()
  }
  const start = Math.max(samples[0].at, cutoff)
  let tokens = 0
  for (let i = 1; i < samples.length; i++) {
    const previous = samples[i - 1].at
    const sample = samples[i]
    tokens += sample.tokens * ((sample.at - Math.max(previous, start)) / (sample.at - previous))
  }
  return { at: start, tokens }
}

export class SessionOutputRates {
  private readonly meters = new Map<string, Meter>()
  constructor(
    private readonly emit: (event: RateEvent) => void,
    private readonly now = () => performance.now()
  ) {}

  syncModel(sessionId: string, agent: Meter['agent'], model: Meter['model']): void {
    const meter = this.meters.get(sessionId)
    if (!meter) {
      return
    }
    if (meter.agent !== agent || (model && meter.model && meter.model !== model)) {
      this.clear(sessionId)
    } else {
      meter.model ??= model
    }
  }

  observe(
    sessionId: string,
    agent: Meter['agent'],
    model: Meter['model'],
    turn: string,
    text: string,
    response?: 'start' | number,
    waitMs?: number
  ): void {
    const at = this.now()
    this.syncModel(sessionId, agent, model)
    let meter = this.meters.get(sessionId)
    if (!text && response !== 'start') {
      if (meter?.turn === turn) {
        if (response === undefined) {
          this.pause(sessionId)
        } else if (
          meter.request &&
          (meter.segmentTokens || meter.request === 'response') &&
          Number.isSafeInteger(response) &&
          response > 0 &&
          at > meter.start &&
          at - meter.start <= MAX_RESPONSE
        ) {
          this.pause(sessionId, response, at)
        }
      }
      return
    }
    if (!meter || meter.turn !== turn) {
      this.clear(sessionId)
      meter = {
        agent,
        turn,
        model,
        window: [],
        request: false,
        segmentTokens: 0,
        start: at,
        tokens: 0,
        duration: 0,
        estimated: false,
        sentAt: -Infinity,
        rate: null
      }
      this.meters.set(sessionId, meter)
    }
    const samples = meter.window
    if (response === 'start') {
      if (waitMs !== undefined) {
        this.pause(sessionId)
        if (waitMs >= 0 && waitMs <= MAX_RESPONSE) {
          meter.request = 'response'
          meter.start = at - waitMs
          samples.push({ at: meter.start, tokens: 0 })
        }
        return
      }
      // A delayed send echo must not reset output already observed for this turn.
      if (!samples.length && !meter.duration) {
        meter.request = 'turn'
        meter.start = at
        samples.push({ at, tokens: 0 })
      }
      return
    }
    const last = samples.at(-1)
    const awaitingFirst = meter.request && !meter.segmentTokens
    if (last && (awaitingFirst ? at - last.at > MAX_RESPONSE : at - last.at >= GAP)) {
      this.pause(sessionId)
    }
    if (samples.length && last && (at > last.at || samples.length > 1)) {
      const tokens = estimate(text)
      meter.segmentTokens += tokens
      if (last.at === at) {
        last.tokens += tokens
      } else {
        samples.push({ at, tokens })
      }
    } else if (!samples.length) {
      // Without a request anchor the first chunk and any same-tick flush are untimed.
      meter.start = at
      samples.push({ at, tokens: 0 })
    }
    if (at - meter.start >= MIN_SPAN && at - meter.sentAt >= 500) {
      const window = liveWindow(samples, at)
      meter.sentAt = at
      this.publish(sessionId, meter, 'live', window.tokens, at - window.at)
    }
    clearTimeout(meter.timer)
    meter.timer = setTimeout(() => this.pause(sessionId), GAP)
    meter.timer.unref?.()
  }

  pause(sessionId: string, output?: number, end?: number): void {
    const meter = this.meters.get(sessionId)
    const last = meter?.window.at(-1)
    if (!meter || !last) {
      return
    }
    clearTimeout(meter.timer)
    meter.timer = undefined
    const duration = (end ?? last.at) - meter.start
    meter.window.length = 0
    meter.request = false
    if (output || (duration >= MIN_SPAN && meter.segmentTokens)) {
      meter.duration += Math.max(duration, MIN_DURATION)
      meter.tokens += output ?? meter.segmentTokens
      meter.estimated ||= output === undefined
      this.publish(sessionId, meter, 'average', meter.tokens, meter.duration)
    }
    meter.segmentTokens = 0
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
    meter.rate = {
      tokensPerSecond: (tokens * 1000) / Math.max(ms, MIN_DURATION),
      approximate: phase === 'live' || meter.estimated,
      phase
    }
    this.emit({ type: 'outputRate', sessionId, agent: meter.agent, rate: meter.rate })
  }
}
