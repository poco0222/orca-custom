import { it, expect, vi } from 'vitest'
import { SessionOutputRates } from './session-output-rates'
import type { AgentSessionStatusEvent } from '../../../../shared/agent-session/agent-session-wire'

it('times only deltas after the first chunk of each segment and replays the weighted rate until replacement', () => {
  let at = 0
  const events: AgentSessionStatusEvent[] = []
  const rates = new SessionOutputRates(
    (e) => events.push(e),
    () => at
  )
  const write = (time: number, text: string, turn = 'a', model = 'one') => {
    at = time
    rates.observe('s', 'claude', model, turn, text)
  }
  write(0, 'untimed first chunk')
  expect(events).toEqual([])
  write(500, 'abcd')
  expect(events.at(-1)).toMatchObject({
    rate: { phase: 'live', approximate: true, tokensPerSecond: 2 }
  })
  rates.observe('s', 'claude', 'one', 'a', '')
  write(12000, 'untimed after tool')
  write(13000, '你好世界五')
  rates.observe('s', 'claude', 'one', 'a', '')
  write(18000, 'untimed after tool')
  rates.pause('s')
  const replay: AgentSessionStatusEvent[] = []
  rates.replay((e) => replay.push(e))
  expect(replay).toEqual([
    {
      type: 'outputRate',
      sessionId: 's',
      agent: 'claude',
      rate: { phase: 'average', approximate: true, tokensPerSecond: 4 }
    }
  ])
  write(20000, 'new turn', 'b')
  expect(events.at(-1)).toMatchObject({ rate: null })
  write(21000, 'abcd', 'b')
  write(21500, 'new model', 'b', 'two')
  expect(events.at(-1)).toMatchObject({ rate: null })
  write(22500, '好', 'b', 'two')
  rates.clear('s')
  rates.replay((e) => replay.push(e))
  expect(replay).toHaveLength(1)
})

it('replaces a timed response once, then excludes tool waits and turn-wide usage', () => {
  let at = 0
  const events: AgentSessionStatusEvent[] = []
  const rates = new SessionOutputRates(
    (e) => events.push(e),
    () => at
  )
  rates.observe('s', 'claude', undefined, 'a', '', 'start')
  at = 2000
  rates.observe('s', 'claude', 'one', 'a', '数据')
  expect(events.at(-1)).toMatchObject({
    rate: { phase: 'live', approximate: true, tokensPerSecond: 1 }
  })
  at = 2500
  rates.observe('s', 'claude', undefined, 'a', '', 10)
  rates.observe('s', 'claude', 'one', 'a', '', 10)
  expect(events).toHaveLength(2)
  expect(events.at(-1)).toMatchObject({
    rate: { phase: 'average', approximate: false, tokensPerSecond: 4 }
  })
  rates.observe('s', 'claude', 'one', 'a', '')
  at = 4000
  rates.observe('s', 'claude', 'one', 'a', 'untimed')
  rates.observe('s', 'claude', 'one', 'a', 'same tick')
  at = 4100
  rates.observe('s', 'claude', 'one', 'a', '两个')
  rates.observe('s', 'claude', 'one', 'a', '', 200)
  rates.pause('s')
  expect(events.at(-1)).toMatchObject({
    rate: { phase: 'average', approximate: true, tokensPerSecond: 12000 / 2600 }
  })
  rates.observe('s', 'claude', 'one', 'b', '', 'start')
  expect(events.at(-1)).toMatchObject({ rate: null })
})

it('does not infer a rate from a single untimed chunk or combine sub-threshold bursts', () => {
  let at = 0
  const events: AgentSessionStatusEvent[] = []
  const rates = new SessionOutputRates(
    (e) => events.push(e),
    () => at
  )
  for (let i = 0; i < 4; i++) {
    rates.observe('s', 'codex', undefined, 'a', 'unknown')
    rates.observe('s', 'codex', undefined, 'a', 'coalesced')
    at += 90
    rates.observe('s', 'codex', undefined, 'a', 'burst')
    rates.observe('s', 'codex', undefined, 'a', '')
  }
  rates.observe('s', 'codex', undefined, 'a', 'unknown')
  rates.observe('s', 'codex', undefined, 'a', '', 12)
  rates.pause('s')
  expect(events).toEqual([])
})

it.each([
  [4000],
  [3600, 4000],
  [1000],
  [100, 200, 300, 4000],
  [200, 3000],
  [500, 1000, 1500, 2000, 2500, 3000, 3500, 4000]
])('reconciles 160 tokens in four seconds regardless of stream delivery (%s)', (...times) => {
  vi.useFakeTimers()
  try {
    let at = 0
    const events: AgentSessionStatusEvent[] = []
    const rates = new SessionOutputRates(
      (e) => events.push(e),
      () => at
    )
    rates.observe('s', 'codex', undefined, 't', '', 'start')
    for (const time of times) {
      vi.advanceTimersByTime(time - at)
      at = time
      rates.observe('s', 'codex', undefined, 't', '字'.repeat(160 / times.length))
    }
    vi.advanceTimersByTime(4000 - at)
    at = 4000
    rates.pause('s')
    rates.observe('s', 'codex', undefined, 't', '', 160)
    const replay: AgentSessionStatusEvent[] = []
    rates.replay((e) => replay.push(e))
    expect(replay).toEqual([
      {
        type: 'outputRate',
        sessionId: 's',
        agent: 'codex',
        rate: { phase: 'average', approximate: false, tokensPerSecond: 40 }
      }
    ])
    expect(events.at(-1)).toEqual(replay[0])
  } finally {
    vi.useRealTimers()
  }
})

it('freezes on the first tool and replaces estimates without padding short responses', () => {
  let at = 0
  const events: AgentSessionStatusEvent[] = []
  const rates = new SessionOutputRates(
    (e) => events.push(e),
    () => at
  )
  const response = (value?: number | 'start', wait?: number) =>
    rates.observe('s', 'claude', undefined, 't', '', value, wait)
  response('start')
  at = 60
  response(3)
  expect(events).toEqual([])
  at = 1000
  response('start', 40)
  response(1)
  expect(events.at(-1)).toMatchObject({
    rate: { phase: 'average', tokensPerSecond: 40, approximate: false }
  })
  at = 2000
  response('start', 0)
  at = 2300
  rates.observe('s', 'claude', undefined, 't', '数据')
  at = 3000
  response()
  at = 7000
  response()
  response(40)
  response(40)
  expect(events.at(-1)).toMatchObject({
    rate: { phase: 'average', tokensPerSecond: 40, approximate: false }
  })
})

it('leaves live on silence and cannot relight it while stopped, but still reconciles the whole request', () => {
  vi.useFakeTimers()
  try {
    let at = 0
    const events: AgentSessionStatusEvent[] = []
    const rates = new SessionOutputRates(
      (e) => events.push(e),
      () => at
    )
    rates.observe('s', 'codex', undefined, 't', '', 'start')
    at = 1000
    rates.observe('s', 'codex', undefined, 't', '数据')
    expect(events.at(-1)).toMatchObject({ rate: { phase: 'live' } })
    vi.advanceTimersByTime(1500)
    expect(events.at(-1)).toMatchObject({ rate: { phase: 'average', approximate: true } })
    at = 3000
    rates.observe('s', 'codex', undefined, 't', '数据', undefined, undefined, false)
    expect(events.at(-1)).toMatchObject({ rate: { phase: 'average' } })
    at = 4000
    rates.observe('s', 'codex', undefined, 't', '', 160)
    expect(events.at(-1)).toMatchObject({
      rate: { phase: 'average', approximate: false, tokensPerSecond: 40 }
    })
  } finally {
    vi.useRealTimers()
  }
})
