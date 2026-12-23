import type { OutputResponse } from '../journal-ingress/structured-agent-session-ephemeral-publications'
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
  request: 'turn' | 'response' | 'resume' | 'unanchored'
  sealed?: number
  measured?: number
  interrupted: boolean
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
    response?: OutputResponse,
    waitMs?: number,
    working = true
  ): void {
    const at = this.now()
    this.syncModel(sessionId, agent, model)
    let meter = this.meters.get(sessionId)
    if (!meter || meter.turn !== turn) {
      if (!text && response !== 'start') {
        return
      }
      this.clear(sessionId)
      meter = {
        agent,
        turn,
        model,
        window: [],
        request: 'unanchored',
        interrupted: false,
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
    if (response === 'partial') {
      meter.estimated = true
      this.pause(sessionId)
      return
    }
    if (response === 'start' || response === 'resume') {
      if (
        response === 'start' &&
        waitMs === undefined &&
        (meter.window.length || meter.duration || meter.interrupted)
      ) {
        return
      }
      if (waitMs !== undefined && !(waitMs >= 0 && waitMs <= MAX_RESPONSE)) {
        meter.estimated = true
        return
      }
      this.pause(sessionId)
      this.begin(
        meter,
        at - (waitMs ?? 0),
        response === 'resume' ? 'resume' : waitMs === undefined ? 'turn' : 'response'
      )
      return
    }
    if (!text) {
      if (response === undefined || response === 'interrupted') {
        meter.interrupted = true
        // A close-only tool or wakeup exposes the wait after it already happened.
        meter.sealed ??= response === 'interrupted' ? (meter.window.at(-1)?.at ?? at) : at
      } else {
        if (
          meter.measured !== undefined ||
          meter.request === 'unanchored' ||
          (agent === 'antigravity' && meter.interrupted) ||
          !Number.isSafeInteger(response) ||
          response <= 0
        ) {
          return
        }
        const duration = (meter.sealed ?? at) - meter.start
        if (duration <= 0 || duration > MAX_RESPONSE) {
          return
        }
        meter.measured = response
        meter.sealed ??= at
      }
      this.pause(sessionId)
      return
    }
    if (meter.sealed !== undefined || !meter.window.length) {
      this.begin(meter, at, 'unanchored')
    }
    const samples = meter.window
    const last = samples.at(-1)
    if (!last) {
      return
    }
    if (at > last.at || samples.length > 1 || meter.request !== 'unanchored') {
      const tokens = estimate(text)
      meter.segmentTokens += tokens
      if (last.at === at) {
        last.tokens += tokens
      } else {
        samples.push({ at, tokens })
      }
    }
    if (!working) {
      if (meter.rate?.phase === 'live' || at - meter.sentAt >= 500) {
        meter.sentAt = at
        this.pause(sessionId)
      }
      return
    }
    if (at - meter.start >= MIN_SPAN && at - meter.sentAt >= 500) {
      const window = liveWindow(samples, at)
      meter.sentAt = at
      this.publish(sessionId, meter, 'live', window.tokens, at - window.at, true)
    }
    clearTimeout(meter.timer)
    meter.timer = setTimeout(() => this.pause(sessionId), GAP)
    meter.timer.unref?.()
  }

  private begin(meter: Meter, start: number, request: Meter['request']): void {
    const total = this.total(meter)
    meter.tokens = total.tokens
    meter.duration = total.duration
    meter.estimated = total.estimated || request === 'unanchored'
    meter.request = request
    meter.start = start
    meter.window = [{ at: start, tokens: 0 }]
    meter.segmentTokens = 0
    meter.measured = undefined
    meter.sealed = undefined
    meter.sentAt = -Infinity
  }

  // Only the current segment is replaceable. A tool freezes its end before usage arrives.
  private total(meter: Meter) {
    const end = meter.sealed ?? meter.window.at(-1)?.at ?? meter.start
    const span = end - meter.start
    const tokens = meter.measured ?? meter.segmentTokens
    const include = tokens > 0 && span > 0 && (meter.request !== 'unanchored' || span >= MIN_SPAN)
    return {
      tokens: meter.tokens + (include ? tokens : 0),
      duration: meter.duration + (include ? span : 0),
      estimated:
        meter.estimated ||
        (include &&
          (meter.measured === undefined || meter.request === 'resume' || span > MAX_RESPONSE))
    }
  }

  pause(sessionId: string): void {
    const meter = this.meters.get(sessionId)
    if (!meter) {
      return
    }
    clearTimeout(meter.timer)
    meter.timer = undefined
    const total = this.total(meter)
    if (total.duration >= MIN_SPAN) {
      this.publish(sessionId, meter, 'average', total.tokens, total.duration, total.estimated)
    } else if (meter.rate) {
      meter.rate = null
      this.emit({ type: 'outputRate', sessionId, agent: meter.agent, rate: null })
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
    ms: number,
    approximate: boolean
  ): void {
    const tokensPerSecond = (tokens * 1000) / ms
    if (
      meter.rate?.phase === phase &&
      meter.rate.tokensPerSecond === tokensPerSecond &&
      meter.rate.approximate === approximate
    ) {
      return
    }
    meter.rate = { tokensPerSecond, approximate, phase }
    this.emit({ type: 'outputRate', sessionId, agent: meter.agent, rate: meter.rate })
  }
}
