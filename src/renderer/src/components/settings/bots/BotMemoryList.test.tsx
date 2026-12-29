// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { BotMemoryList } from './BotMemoryList'
import type { BotMemoryEdits } from './use-bot-memory-drafts'

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast: { error: toastError } }))

type Sent = { call: string; land: () => void; fail: () => void }

const DISK = ['# Memory', '', '- 2026-11-02 fact A', '- 2026-11-01 fact B', ''].join('\n')

let sent: Sent[]
let reads: (() => void)[]
const settle = (step: () => void): Promise<void> => act(async () => step())

/** A host that answers each change and each re-read only when the test says so. */
function openMemory(): { unmount: () => void; show: (disk: string) => void } {
  const send = (call: string): Promise<void> =>
    new Promise((resolve, reject) => {
      sent.push({ call, land: resolve, fail: () => reject(new Error('host offline')) })
    })
  const edits: BotMemoryEdits = {
    add: (text) => send(`add ${text}`),
    reword: (fact, text) => send(`reword ${fact} > ${text}`),
    forget: (fact) => send(`forget ${fact}`)
  }
  const refresh = (): Promise<void> => new Promise((resolve) => reads.push(resolve))
  const list = (disk: string): React.JSX.Element => (
    <TooltipProvider>
      <BotMemoryList file={{ disk, refresh }} edits={edits} />
    </TooltipProvider>
  )
  const view = render(list(DISK))
  return { unmount: view.unmount, show: (disk) => view.rerender(list(disk)) }
}

const editors = (): HTMLTextAreaElement[] =>
  screen.queryAllByRole<HTMLTextAreaElement>('textbox', { name: 'Memory' })
const quickAdd = (): HTMLInputElement =>
  screen.getByRole<HTMLInputElement>('textbox', { name: 'Add memory' })
const type = (field: HTMLElement, value: string): boolean =>
  fireEvent.change(field, { target: { value } })
const openRow = (text: string): boolean => fireEvent.click(screen.getByText(text))
const calls = (): string[] => sent.map(({ call }) => call)

beforeEach(() => {
  sent = []
  reads = []
  toastError.mockClear()
})
afterEach(cleanup)

it('saves the draft a row switch leaves, and its slow save and re-read never close the next one', async () => {
  openMemory()
  openRow('fact A')
  type(editors()[0], 'fact A edited')
  openRow('fact B')
  expect(calls()).toEqual(['reword fact A > fact A edited'])
  type(editors()[1], 'fact B edited')

  await settle(sent[0].land)
  await settle(reads[0])
  expect(editors().map((editor) => editor.value)).toEqual(['fact B edited'])
})

it('keeps a draft whose save failed after a row switch open to retry', async () => {
  openMemory()
  openRow('fact A')
  type(editors()[0], 'fact A edited')
  openRow('fact B')
  await settle(sent[0].fail)
  expect(toastError).toHaveBeenCalledTimes(1)
  expect(editors().map((editor) => editor.value)).toEqual(['fact A edited', 'fact B'])
  expect(editors()[0].readOnly).toBe(false)

  fireEvent.keyDown(editors()[0], { key: 'Enter' })
  expect(calls()).toEqual(['reword fact A > fact A edited', 'reword fact A > fact A edited'])
})

it.each([
  [
    'an edit',
    () => {
      openRow('fact A')
      type(editors()[0], 'fact A edited')
      fireEvent.keyDown(editors()[0], { key: 'Enter' })
    }
  ],
  ['a forget', () => fireEvent.click(screen.getAllByRole('button', { name: 'Forget' })[0])]
])(
  'saves a Quick add typed beside %s still on its way when Settings closes',
  async (_name, send) => {
    const view = openMemory()
    send()
    type(quickAdd(), 'new fact')
    const [first] = calls()
    view.unmount()
    expect(calls()).toEqual([first, 'add new fact'])
  }
)

it('saves an open edit when Settings closes while a Quick add is on its way, sending neither twice', () => {
  const view = openMemory()
  type(quickAdd(), 'new fact')
  fireEvent.keyDown(quickAdd(), { key: 'Enter' })
  openRow('fact A')
  type(editors()[0], 'fact A edited')
  view.unmount()
  expect(calls()).toEqual(['add new fact', 'reword fact A > fact A edited'])
})

it('sends nothing again when Settings closes between a save landing and its re-read', async () => {
  const view = openMemory()
  openRow('fact A')
  type(editors()[0], 'fact A edited')
  type(quickAdd(), 'new fact')
  fireEvent.keyDown(editors()[0], { key: 'Enter' })
  fireEvent.keyDown(quickAdd(), { key: 'Enter' })
  await settle(sent[0].land)
  await settle(sent[1].land)
  view.unmount()
  expect(calls()).toHaveLength(2)
})

it('sends a forget once, and opens no editor on what it is forgetting', async () => {
  openMemory()
  const forget = screen.getAllByRole('button', { name: 'Forget' })[0]
  fireEvent.click(forget)
  fireEvent.click(forget)
  openRow('fact A')
  expect(calls()).toEqual(['forget fact A'])
  expect(editors()).toEqual([])
  await settle(sent[0].fail)
  await settle(reads[0])
  fireEvent.click(forget)
  expect(calls()).toHaveLength(2)
})

it('drops a cancelled draft, and only that one', () => {
  const view = openMemory()
  openRow('fact A')
  type(editors()[0], 'fact A edited')
  type(quickAdd(), 'new fact')
  fireEvent.keyDown(editors()[0], { key: 'Escape' })
  view.unmount()
  expect(calls()).toEqual(['add new fact'])
})

it('offers a draft again when its save fails after Settings closed', async () => {
  const view = openMemory()
  type(quickAdd(), 'new fact')
  view.unmount()
  await settle(sent[0].fail)
  const [, options] = toastError.mock.calls[0]
  expect(options.description).toBe('new fact')
  options.action.onClick()
  expect(calls()).toEqual(['add new fact', 'add new fact'])
})

it('keeps the caret in the open draft when another change moves its line', () => {
  const view = openMemory()
  openRow('fact B')
  const editor = editors()[0]
  view.show(DISK.replace('- 2026-11-02 fact A\n', ''))
  expect(editors()[0]).toBe(editor)
  view.show('# Memory\n')
  expect(editors()[0]).toBe(editor)
  expect(within(document.body).queryByText('No facts saved yet.')).toBeNull()
})
