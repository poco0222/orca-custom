import { it, expect } from 'vitest'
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
  rates.pause('s')
  write(12000, 'untimed after tool')
  write(13000, '你好世界五')
  write(18000, 'untimed after gap')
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
    rate: { phase: 'average', approximate: true, tokensPerSecond: 4 }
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
    rates.pause('s')
  }
  rates.observe('s', 'codex', undefined, 'a', 'unknown')
  rates.observe('s', 'codex', undefined, 'a', '', 12)
  rates.pause('s')
  expect(events).toEqual([])
})
