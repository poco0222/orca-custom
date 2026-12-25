import { expect, it } from 'vitest'
import type { NativeChatLiveLine } from '../../../../../../../../shared/native-chat/transcript/row-content/native-chat-live-line'
import type {
  NativeChatBlock,
  NativeChatMessage
} from '../../../../../../../../shared/native-chat/native-chat-types'
import { nativeChatActivityLook, nativeChatLiveStep } from './native-chat-activity-look'

const LINE: NativeChatLiveLine = {
  thinking: false,
  stopping: false,
  activityText: null,
  waitingFor: null,
  reasoning: null
}

const call = (
  name: string,
  input: unknown = {},
  state: 'running' | 'completed' = 'running'
): NativeChatBlock => ({ type: 'tool-call', name, input, state })

let nextId = 0
const row = (
  role: NativeChatMessage['role'],
  blocks: NativeChatBlock[],
  extra: Partial<NativeChatMessage> = {}
): NativeChatMessage => ({
  id: `row-${++nextId}`,
  role,
  blocks,
  timestamp: 0,
  source: 'transcript',
  ...extra
})
const step = (...rows: NativeChatMessage[]) => nativeChatLiveStep(rows, () => true)

it('names the step by the newest running tool', () => {
  expect(step(row('tool', [call('Read', { file_path: 'a.ts' })]))).toBe('searching')
  expect(step(row('tool', [call('Edit', { file_path: 'a.ts' })]))).toBe('shaping')
  expect(step(row('tool', [call('Bash', { command: 'pnpm test' })]))).toBe('working')
  expect(
    step(row('tool', [call('Bash', { command: 'orca orchestration check --all --wait' })]))
  ).toBe('listening')
  expect(
    step(
      row('tool', [call('Bash', { command: 'ls' })]),
      row('tool', [call('Grep', {}, 'completed')])
    )
  ).toBe('working')
})

it('is writing only while its newest row is a reply still arriving', () => {
  const text: NativeChatBlock = { type: 'text', text: 'Here' }
  expect(step(row('assistant', [text]))).toBe('composing')
  expect(step(row('assistant', [text], { state: 'completed' }))).toBeNull()
  expect(step(row('user', [text]))).toBeNull()
  expect(nativeChatLiveStep([row('tool', [call('Read')])], () => false)).toBeNull()
})

it('puts a stop, a send and a retry before the step', () => {
  expect(nativeChatActivityLook(null, 'working')).toBeNull()
  expect(nativeChatActivityLook(LINE, 'working')).toBe('working')
  expect(nativeChatActivityLook(LINE, null)).toBe('breathing')
  expect(nativeChatActivityLook({ ...LINE, thinking: true }, null)).toBe('solving')
  expect(nativeChatActivityLook({ ...LINE, thinking: true }, 'composing')).toBe('solving')
  expect(nativeChatActivityLook({ ...LINE, thinking: true }, 'working')).toBe('working')
  expect(nativeChatActivityLook({ ...LINE, stopping: true }, 'working')).toBe('ending')
  expect(nativeChatActivityLook({ ...LINE, waitingFor: 'Claude', delivering: true }, null)).toBe(
    'connecting'
  )
  const retry = { kind: 'rate_limited' as const, attempt: 1 }
  expect(nativeChatActivityLook({ ...LINE, retry: { ...retry, retryAt: 9 } }, 'working')).toBe(
    'limited'
  )
  expect(nativeChatActivityLook({ ...LINE, retry }, 'working')).toBe('connecting')
})
