// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { NativeChatDictationButton } from './NativeChatDictationButton'

// Guards the microphone: a hold must start on purpose, and never outlive its own press.
const start = vi.fn()
const end = vi.fn()
const MOUSE = { pointerId: 1, isPrimary: true, button: 0, buttons: 1, pointerType: 'mouse' }

const view = (props: { disabled?: boolean; isHoldMode?: boolean; at?: string } = {}) => (
  <TooltipProvider>
    <NativeChatDictationButton
      key={props.at}
      disabled={props.disabled ?? false}
      isDictating={false}
      isHoldMode={props.isHoldMode ?? true}
      onToggle={() => {}}
      onHoldStart={start}
      onHoldEnd={end}
    />
  </TooltipProvider>
)
const mic = (): HTMLElement => screen.getByRole('button')

beforeEach(() => {
  start.mockClear()
  end.mockClear()
})
afterEach(cleanup)

it.each([
  ['the middle button', { button: 1, buttons: 4 }],
  ['the right button', { button: 2, buttons: 2 }],
  ['a second finger', { isPrimary: false, pointerType: 'touch' }]
])('does not record for %s', (_name, press) => {
  render(view())
  fireEvent.pointerDown(mic(), { ...MOUSE, ...press })
  expect(start).not.toHaveBeenCalled()
})

it.each(['mouse', 'touch', 'pen'])('records while a %s holds it, and stops once', (pointerType) => {
  render(view())
  fireEvent.pointerDown(mic(), { ...MOUSE, pointerType })
  expect(start).toHaveBeenCalledTimes(1)
  fireEvent.pointerUp(mic(), { ...MOUSE, pointerType, pointerId: 2 })
  expect(end).not.toHaveBeenCalled()
  fireEvent.pointerUp(mic(), { ...MOUSE, pointerType, buttons: 0 })
  fireEvent.lostPointerCapture(mic(), { ...MOUSE, pointerType, buttons: 0 })
  expect(end).toHaveBeenCalledTimes(1)
})

it.each([
  [
    'moves off with another button down too',
    () => fireEvent.pointerLeave(mic(), { ...MOUSE, buttons: 3 })
  ],
  [
    'lets go while another button stays down',
    () => fireEvent.pointerMove(mic(), { ...MOUSE, buttons: 2 })
  ],
  ['is cancelled', () => fireEvent.pointerCancel(mic(), MOUSE)],
  ['loses its capture', () => fireEvent.lostPointerCapture(mic(), MOUSE)]
])('stops when the press %s', (_name, act) => {
  render(view())
  fireEvent.pointerDown(mic(), MOUSE)
  act()
  expect(end).toHaveBeenCalledTimes(1)
})

it.each([
  ['disabled', { disabled: true }],
  ['switched to toggle mode', { isHoldMode: false }]
])('stops when the button is %s mid-press', (_name, props) => {
  const { rerender } = render(view())
  fireEvent.pointerDown(mic(), MOUSE)
  rerender(view(props))
  expect(end).toHaveBeenCalledTimes(1)
  fireEvent.pointerUp(mic(), { ...MOUSE, buttons: 0 })
  expect(end).toHaveBeenCalledTimes(1)
})

it('keeps recording when the composer redraws the button, until the press ends', async () => {
  const { rerender } = render(view({ at: 'one row' }))
  fireEvent.pointerDown(mic(), MOUSE)
  rerender(view({ at: 'two rows' }))
  await Promise.resolve()
  expect(end).not.toHaveBeenCalled()
  fireEvent.pointerUp(document.body, { ...MOUSE, buttons: 0 })
  expect(end).toHaveBeenCalledTimes(1)
})

it('stops once and lets go of the pointer when its composer closes mid-press', async () => {
  const { unmount } = render(view())
  fireEvent.pointerDown(mic(), MOUSE)
  unmount()
  await Promise.resolve()
  expect(end).toHaveBeenCalledTimes(1)
  fireEvent.pointerUp(document.body, { ...MOUSE, buttons: 0 })
  expect(end).toHaveBeenCalledTimes(1)
})

it('stops when the redrawn button is disabled mid-press', () => {
  const { rerender } = render(view({ at: 'one row' }))
  fireEvent.pointerDown(mic(), MOUSE)
  rerender(view({ at: 'two rows' }))
  rerender(view({ at: 'two rows', disabled: true }))
  expect(end).toHaveBeenCalledTimes(1)
})
