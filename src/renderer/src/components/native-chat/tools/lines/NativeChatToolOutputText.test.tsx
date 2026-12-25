// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { NativeChatToolOutputText } from './NativeChatToolOutputText'

const VIEW = 100
const LINE = 20

let root: Root
let container: HTMLElement
let count = 0

/** happy-dom lays nothing out: a line is 20px, the view 100px, and scrollTop stops at the end. */
function pre(): HTMLPreElement {
  return container.querySelector('pre')!
}

function end(): number {
  return pre().scrollHeight - VIEW
}

function draw(lines: number, followsEnd = true): void {
  count = lines
  const text = Array.from({ length: lines }, (_, index) => `line ${index}`).join('\n')
  act(() =>
    root.render(
      <NativeChatToolOutputText text={text} live isError={false} followsEnd={followsEnd} />
    )
  )
}

/** The reader's move, whose scroll event has not been delivered yet. */
function move(by: number): void {
  pre().scrollTop += by
}

function deliverScroll(): void {
  act(() => void pre().dispatchEvent(new Event('scroll')))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] })
  const tops = new WeakMap<Element, number>()
  const heightOf = (element: Element): number =>
    (element.textContent ?? '').split('\n').length * LINE
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return heightOf(this)
  })
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(VIEW)
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(function (this: Element) {
    return Math.min(tops.get(this) ?? 0, Math.max(0, heightOf(this) - VIEW))
  })
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(function (
    this: Element,
    top: number
  ) {
    tops.set(this, Math.min(Math.max(0, top), Math.max(0, heightOf(this) - VIEW)))
  })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('yields to a reader who scrolls up before the opening scroll is reported', () => {
  draw(50)
  expect(pre().scrollTop).toBe(end())
  move(-60)
  const left = pre().scrollTop
  deliverScroll()
  draw(51)
  draw(52)
  expect(pre().scrollTop).toBe(left)
})

it('yields when the output grows before the upward scroll is reported', () => {
  draw(50)
  deliverScroll()
  move(-6)
  const left = pre().scrollTop
  draw(51)
  deliverScroll()
  draw(52)
  expect(pre().scrollTop).toBe(left)
})

it('yields to one pixel at a time', () => {
  draw(50)
  move(-1)
  deliverScroll()
  const left = pre().scrollTop
  draw(51)
  expect(pre().scrollTop).toBe(left)
})

it('follows again only once the reader is back at the end', () => {
  draw(50)
  move(-200)
  deliverScroll()
  vi.advanceTimersByTime(1000)
  move(100)
  deliverScroll()
  const short = pre().scrollTop
  draw(51)
  expect(pre().scrollTop).toBe(short)
  vi.advanceTimersByTime(1000)
  move(9000)
  deliverScroll()
  draw(count + 1)
  expect(pre().scrollTop).toBe(end())
})

it('counts reaching the end that was on screen while more output was being drawn', () => {
  draw(50)
  move(-200)
  deliverScroll()
  const shown = end()
  draw(53)
  pre().scrollTop = shown
  deliverScroll()
  draw(54)
  expect(pre().scrollTop).toBe(end())
})

it('does not count an end that was passed long ago', () => {
  draw(50)
  move(-200)
  deliverScroll()
  const old = end()
  draw(90)
  vi.advanceTimersByTime(1000)
  pre().scrollTop = old
  deliverScroll()
  draw(91)
  expect(pre().scrollTop).toBe(old)
})

it('keeps following when the output itself gets shorter', () => {
  draw(50)
  draw(30)
  deliverScroll()
  draw(60)
  expect(pre().scrollTop).toBe(end())
})

it('stays put with the selection intact while the reader selects in it', () => {
  draw(50)
  const text = pre().firstChild!
  document.getSelection()!.setBaseAndExtent(text, 0, text, 6)
  const held = pre().scrollTop
  draw(51)
  draw(52)
  expect(pre().scrollTop).toBe(held)
  expect(document.getSelection()!.toString()).toBe('line 0')
})
