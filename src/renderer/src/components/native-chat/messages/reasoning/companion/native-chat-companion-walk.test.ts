// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { NativeChatCompanionWalk } from './native-chat-companion-walk'

const VIEW = 400
let scrollTop = 0
const animate = vi.fn()

/** A box at `top` in the scrolled content, as the page would report it. */
function box(top: () => number, height: number, width = 16): HTMLElement {
  const element = document.createElement('span')
  element.getBoundingClientRect = () => new DOMRect(0, top(), width, height)
  return element
}

function setUp(): {
  walk: NativeChatCompanionWalk
  slotAt: (y: number) => HTMLElement
  y: () => string
} {
  const node = document.createElement('span')
  node.animate = animate
  const scroller = box(() => 0, VIEW, 600)
  Object.defineProperties(scroller, {
    clientHeight: { value: VIEW },
    scrollTop: { get: () => scrollTop }
  })
  const walk = new NativeChatCompanionWalk(
    node,
    box(() => -scrollTop, 0, 0),
    scroller
  )
  return {
    walk,
    slotAt: (y) => box(() => y - scrollTop, 16),
    y: () => node.style.translate.split(' ')[1]!
  }
}

beforeEach(() => {
  scrollTop = 0
  // Frames never run: what is seen is where the dots were put, not walked to.
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => {})
  animate.mockReset()
})
afterEach(() => vi.unstubAllGlobals())

/** The same slot, pushed down by a line of the reply above it. */
function grow(slot: HTMLElement, to: number): void {
  slot.getBoundingClientRect = () => new DOMRect(0, to - scrollTop, 16, 16)
}

it('never fades in again while a growing reply runs ahead of the scroll', () => {
  const { walk, slotAt } = setUp()
  const slot = slotAt(370)
  walk.place(slot, false)
  for (const top of [404, 438, 472, 900]) {
    grow(slot, top)
    walk.to(slot)
  }
  expect(animate).not.toHaveBeenCalled()
})

it('keeps to its slot without motion while nobody sees it', () => {
  const { walk, slotAt, y } = setUp()
  const slot = slotAt(100)
  walk.place(slot, false)
  walk.setAway(true)
  grow(slot, 300)
  walk.to(slot)
  expect(y()).toBe('300.00px')
  walk.to(slotAt(340))
  walk.setAway(false)
  expect(y()).toBe('340.00px')
  expect(animate).not.toHaveBeenCalled()
})

it('fades in where it cannot walk to another slot', () => {
  const { walk, slotAt, y } = setUp()
  walk.place(slotAt(20), false)
  walk.to(slotAt(370))
  expect(y()).toBe('370.00px')
  expect(animate).toHaveBeenCalledOnce()
})
