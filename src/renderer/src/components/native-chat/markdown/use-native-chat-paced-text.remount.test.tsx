// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useNativeChatPacedText } from './use-native-chat-paced-text'
import { NativeChatReplyRevealsContext } from './native-chat-reply-reveals'
import { createNativeChatReplyRevealTracker } from '../../../../../shared/native-chat/transcript/row-content/native-chat-reply-reveals'

type TestRange = { startContainer: Text; startOffset: number; endOffset: number }

const highlights = new Map<string, Set<TestRange>>()

beforeEach(() => {
  highlights.clear()
  vi.stubGlobal('Highlight', class extends Set<TestRange> {})
  vi.stubGlobal(
    'StaticRange',
    class {
      constructor(init: TestRange) {
        Object.assign(this, init)
      }
    }
  )
  vi.stubGlobal('CSS', { highlights })
  vi.useFakeTimers({
    toFake: [
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'performance',
      'setTimeout',
      'clearTimeout'
    ]
  })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function Reply({ text, streaming }: { text: string; streaming: boolean }): React.JSX.Element {
  const root = useRef<HTMLDivElement | null>(null)
  const paced = useNativeChatPacedText('reply', text, streaming, root)
  return (
    <div ref={root} data-testid="reply" data-flow-revealing={paced.revealing ? 'true' : undefined}>
      <p>{paced.text}</p>
    </div>
  )
}

const START = '开头的一句话。'
const LONGER = `${START}${'后面接着写的正文，还没有全部显出来。'.repeat(5)}`

function setUp() {
  const { reveals } = createNativeChatReplyRevealTracker()
  const element = (text: string, streaming: boolean): React.JSX.Element => (
    <NativeChatReplyRevealsContext.Provider value={reveals}>
      <Reply text={text} streaming={streaming} />
    </NativeChatReplyRevealsContext.Provider>
  )
  const mount = (text: string, streaming: boolean) => {
    const view = render(element(text, streaming))
    const reply = view.getByTestId('reply')
    const hidden = (): number =>
      [...(highlights.get('native-chat-flow-0') ?? [])].reduce(
        (sum, range) => sum + range.endOffset - range.startOffset,
        0
      )
    return {
      draw: (next: string, nextStreaming: boolean) => view.rerender(element(next, nextStreaming)),
      unmount: view.unmount,
      revealing: () => reply.dataset.flowRevealing === 'true',
      drawn: () => reply.textContent,
      hidden,
      unclear: () => [...highlights.values()].reduce((sum, ranges) => sum + ranges.size, 0)
    }
  }
  return { reveals, mount }
}

const pass = (ms: number): void => act(() => void vi.advanceTimersByTime(ms))

/** A reply all laid out whose writing has only started when its row is unmounted. */
function unmountedMidReveal() {
  const { reveals, mount } = setUp()
  const first = mount(START, true)
  first.draw(LONGER, true)
  pass(150)
  expect(first.drawn()).toBe(LONGER)
  const hidden = first.hidden()
  expect(hidden).toBeGreaterThan(0)
  first.unmount()
  return { reveals, mount, hidden }
}

it('is still revealing when it mounts again before its last character, and resumes there', () => {
  const { mount, hidden } = unmountedMidReveal()
  const again = mount(LONGER, true)
  expect(again.revealing()).toBe(true)
  expect(again.drawn()).toBe(LONGER)
  expect(again.hidden()).toBe(hidden)
})

it('writes the rest out when the turn ends right after it mounts again', () => {
  const { reveals, mount, hidden } = unmountedMidReveal()
  const again = mount(LONGER, true)
  again.draw(LONGER, false)
  expect(again.revealing()).toBe(true)
  expect(again.hidden()).toBe(hidden)
  let left = hidden
  for (let frame = 0; frame < 120 && again.revealing(); frame++) {
    pass(16)
    expect(again.hidden()).toBeLessThanOrEqual(left)
    left = again.hidden()
    // The actions and the companion take over on this signal, so nothing may still be fading.
    if (!again.revealing()) {
      expect(again.unclear()).toBe(0)
    }
  }
  expect(again.revealing()).toBe(false)
  expect(highlights.size).toBe(0)
  expect(reveals.drawn.has('reply')).toBe(false)
})

it('has nothing left to reveal when all of it was visible before it unmounted', () => {
  const { mount } = setUp()
  const first = mount(START, true)
  first.draw(LONGER, true)
  pass(5000)
  expect(first.hidden()).toBe(0)
  first.unmount()
  const again = mount(LONGER, true)
  expect(again.revealing()).toBe(false)
  expect(again.unclear()).toBe(0)
  again.draw(LONGER, false)
  expect(again.revealing()).toBe(false)
  expect(again.unclear()).toBe(0)
})

it('shows a reply whole whose turn ended while it was unmounted', () => {
  const { reveals, mount } = unmountedMidReveal()
  const again = mount(LONGER, false)
  expect(again.revealing()).toBe(false)
  expect(again.unclear()).toBe(0)
  expect(reveals.drawn.has('reply')).toBe(false)
})
