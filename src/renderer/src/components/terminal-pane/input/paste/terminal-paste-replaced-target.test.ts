// @vitest-environment happy-dom
import { fireEvent, render, renderHook } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PaneManager } from '@/lib/pane-manager/pane-manager'
import { APP_MENU_PASTE_EVENT } from '@/lib/clipboard/menu/app-menu-paste'
import { setPrimarySelectionEnabled } from '@/lib/clipboard/primary-selection/primary-selection'
import type { ClipboardPasteContent } from '../../../../../../shared/clipboard/clipboard-paste-content'
import type { TerminalPaneCloseController } from '../../layout/close/use-terminal-pane-close-actions'
import type { PtyTransport } from '../../pty-transport/pty-transport-types'
import { useTerminalPrimarySelectionActions } from '../selection/use-terminal-primary-selection-actions'
import { pasteTerminalPaneMenuClipboard } from './terminal-pane-menu-paste'
import { createTerminalPanePasteExecution } from './terminal-pane-paste-execution'
import { registerTerminalPanePasteListeners } from './terminal-pane-paste-listeners'

const NO_CONTENT: ClipboardPasteContent = {
  text: '',
  filePaths: [],
  linkHtml: '',
  hasImage: null
}

// Comfortably past the microtasks a small paste takes from clipboard read to write.
const REBIND_TURNS = 60

async function microtaskTurns(count: number): Promise<void> {
  for (let turn = 0; turn < count; turn += 1) {
    await Promise.resolve()
  }
}

function fakeTransport(initialPtyId: string | null, delivered: string[]) {
  const link = { ptyId: initialPtyId, holding: false }
  const write = (data: string): boolean => delivered.push(`${link.ptyId}:${data}`) > 0
  const transport: PtyTransport = {
    connect: vi.fn(),
    attach: vi.fn(),
    disconnect: vi.fn(),
    resize: () => true,
    sendInputImmediate: write,
    getPtyId: () => link.ptyId,
    isConnected: () => link.ptyId !== null,
    isHoldingInput: () => link.holding,
    sendInput: write,
    sendInputAccepted: async (data) => write(data)
  }
  return { link, transport, write }
}

function setup(initialPtyId: string | null = 'pty-a') {
  const delivered: string[] = []
  const first = fakeTransport(initialPtyId, delivered)
  let live = first
  const container = document.createElement('div')
  document.body.replaceChildren(container)
  const manager = new PaneManager(container, { linkOpenHint: () => '' })
  const pane = manager.createInitialPane()
  const { terminal } = pane
  const { textarea } = terminal
  if (!textarea) {
    throw new Error('xterm helper textarea was not created')
  }
  terminal.onData((data) => live.write(data))
  textarea.focus()
  const focus = vi.spyOn(terminal, 'focus')
  const managerRef = { current: manager }
  const transports = new Map([[pane.id, first.transport]])
  const paneTransportsRef = { current: transports }
  const errors: string[] = []
  const shared = {
    managerRef,
    paneTransportsRef,
    tabId: 'tab-1',
    worktreeId: 'wt-1',
    cwd: '/repo',
    forceBracketedMultilineTextPaste: false
  }
  const controllerFields: Pick<
    TerminalPaneCloseController,
    keyof typeof shared | 'keybindings' | 'setTerminalError'
  > = {
    ...shared,
    keybindings: {},
    setTerminalError: (message) => void errors.push(String(message))
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the paste listeners and execution read only the fields above.
  const controller = controllerFields as TerminalPaneCloseController
  const unregister = registerTerminalPanePasteListeners({
    container,
    controller,
    execution: createTerminalPanePasteExecution(controller, 'linux'),
    isMac: false,
    shortcutPlatform: 'linux'
  })
  dispose = () => {
    unregister()
    manager.destroy()
  }
  const paste = {
    menu: () =>
      void pasteTerminalPaneMenuClipboard(
        { ...shared, onPasteError: (message) => errors.push(message) },
        pane,
        'context-menu'
      ),
    keyboard: () =>
      textarea.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'V',
          code: 'KeyV',
          ctrlKey: true,
          shiftKey: true,
          bubbles: true,
          cancelable: true
        })
      ),
    'app menu': () => window.dispatchEvent(new Event(APP_MENU_PASTE_EVENT, { cancelable: true })),
    'paste event': () =>
      textarea.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true })),
    'middle click': () => {
      vi.stubGlobal('navigator', { userAgent: 'X11; Linux x86_64' })
      setPrimarySelectionEnabled(true)
      const { result } = renderHook(() =>
        useTerminalPrimarySelectionActions({
          managerRef,
          paneTransportsRef,
          tabId: shared.tabId,
          settingsRef: { current: null },
          setTerminalError: controllerFields.setTerminalError
        })
      )
      const { container: surface } = render(
        createElement('div', {
          onMouseDown: result.current.handlePrimarySelectionMiddleMouseDown
        })
      )
      fireEvent.mouseDown(surface.children[0], { button: 1 })
      focus.mockClear()
    }
  }
  return {
    delivered,
    errors,
    first: first.link,
    paste,
    focus,
    restart: () => {
      live = fakeTransport('pty-b', delivered)
      transports.set(pane.id, live.transport)
    }
  }
}

let dispose = (): void => {}
const ui = {
  readClipboardPasteContent: vi.fn(),
  saveClipboardImageAsTempFile: vi.fn(),
  clipboardHasImage: vi.fn(async () => false),
  performNativePaste: vi.fn(),
  readSelectionClipboardText: async (): Promise<string> =>
    (await ui.readClipboardPasteContent()).text,
  writeSelectionClipboardText: vi.fn()
}
const prepareDroppedPaths = vi.fn(async ({ paths }: { paths: string[] }) => ({
  paths,
  failures: []
}))

beforeEach(() => {
  // happy-dom has no canvas; xterm only measures cells and paints an empty overview ruler here.
  Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
    configurable: true,
    value: (type: string) =>
      type === '2d'
        ? { measureText: () => ({ width: 10 }), clearRect: () => {}, fillRect: () => {} }
        : null
  })
  ui.readClipboardPasteContent.mockReset()
  ui.saveClipboardImageAsTempFile.mockReset().mockResolvedValue(null)
  ui.performNativePaste.mockReset()
  prepareDroppedPaths.mockClear()
  vi.stubGlobal('api', { ui, fs: { prepareDroppedPaths } })
})
afterEach(() => {
  dispose()
  setPrimarySelectionEnabled(false)
  vi.unstubAllGlobals()
})

it.each(['menu', 'keyboard', 'app menu', 'paste event'] as const)(
  'never types a %s paste into the terminal that replaced its target during the clipboard read',
  async (entry) => {
    const read = Promise.withResolvers<ClipboardPasteContent>()
    ui.readClipboardPasteContent.mockReturnValue(read.promise)
    const pane = setup()
    pane.paste[entry]()
    expect(ui.readClipboardPasteContent).toHaveBeenCalledOnce()
    pane.restart()
    read.resolve({ ...NO_CONTENT, text: 'rm -rf build' })
    await vi.waitFor(() => expect(pane.errors.length + pane.delivered.length).toBe(1))
    expect(pane.delivered).toEqual([])
    expect(pane.focus).not.toHaveBeenCalled()
  }
)

it.each(['menu', 'keyboard', 'app menu', 'paste event', 'middle click'] as const)(
  'never lets a %s paste follow a reattach onto another terminal, whichever turn it rebinds on',
  async (entry) => {
    for (let turns = 0; turns < REBIND_TURNS; turns += 1) {
      dispose()
      const read = Promise.withResolvers<ClipboardPasteContent>()
      ui.readClipboardPasteContent.mockReturnValue(read.promise)
      const pane = setup()
      pane.paste[entry]()
      // A remote reattach clears the bound id and holds input until the host names a terminal.
      Object.assign(pane.first, { ptyId: null, holding: true })
      read.resolve({ ...NO_CONTENT, text: 'rm -rf build' })
      await microtaskTurns(turns)
      Object.assign(pane.first, { ptyId: 'pty-b', holding: false })
      await vi.waitFor(() => expect(pane.errors.length + pane.delivered.length).toBe(1), {
        interval: 1
      })
      expect({ turns, delivered: pane.delivered }).toEqual({ turns, delivered: [] })
      expect(pane.focus).not.toHaveBeenCalled()
    }
  }
)

it.each(['menu', 'keyboard'] as const)(
  'rechecks a %s paste target at the write itself',
  async (entry) => {
    for (let turns = 0; turns < REBIND_TURNS; turns += 1) {
      dispose()
      const read = Promise.withResolvers<ClipboardPasteContent>()
      ui.readClipboardPasteContent.mockReturnValue(read.promise)
      const pane = setup()
      pane.paste[entry]()
      read.resolve({ ...NO_CONTENT, text: 'rm -rf build' })
      await microtaskTurns(turns)
      pane.first.ptyId = 'pty-b'
      await vi.waitFor(() => expect(pane.errors.length + pane.delivered.length).toBe(1), {
        interval: 1
      })
      expect({
        turns,
        delivered: pane.delivered.filter((data) => !data.startsWith('pty-a:'))
      }).toEqual({ turns, delivered: [] })
    }
  }
)

it('rechecks the target at every chunk of a large paste', async () => {
  for (let turns = 0; turns < REBIND_TURNS; turns += 1) {
    dispose()
    ui.readClipboardPasteContent.mockResolvedValue({ ...NO_CONTENT, text: 'x'.repeat(200_000) })
    const pane = setup()
    pane.paste.keyboard()
    await microtaskTurns(turns)
    pane.first.ptyId = 'pty-b'
    await vi.waitFor(() => expect(pane.errors).toHaveLength(1), { interval: 1 })
    expect({
      turns,
      misdelivered: pane.delivered.filter((data) => !data.startsWith('pty-a:')).length
    }).toEqual({ turns, misdelivered: 0 })
  }
})

it('drops an image path uploaded for a terminal that was replaced meanwhile', async () => {
  ui.readClipboardPasteContent.mockResolvedValue({ ...NO_CONTENT, hasImage: true })
  const upload = Promise.withResolvers<string>()
  ui.saveClipboardImageAsTempFile.mockReturnValue(upload.promise)
  const pane = setup()
  pane.paste.menu()
  await vi.waitFor(() => expect(ui.saveClipboardImageAsTempFile).toHaveBeenCalledOnce())
  pane.first.ptyId = 'pty-b'
  upload.resolve('/tmp/shot.png')
  await vi.waitFor(() => expect(pane.errors.length + pane.delivered.length).toBe(1))
  expect(pane.delivered).toEqual([])
})

it('delivers a large paste made before the terminal first bound', async () => {
  const read = Promise.withResolvers<ClipboardPasteContent>()
  ui.readClipboardPasteContent.mockReturnValue(read.promise)
  const pane = setup(null)
  pane.paste.keyboard()
  pane.first.ptyId = 'pty-a'
  const text = 'x'.repeat(200_000)
  read.resolve({ ...NO_CONTENT, text })
  await vi.waitFor(() =>
    expect(pane.delivered.map((chunk) => chunk.slice('pty-a:'.length)).join('')).toBe(text)
  )
  expect(pane.delivered.length).toBeGreaterThan(1)
  expect(pane.errors).toEqual([])
})

it('keeps the original target when an unread Windows clipboard retries as a native paste', async () => {
  vi.stubGlobal('navigator', { userAgent: 'Windows' })
  ui.readClipboardPasteContent.mockResolvedValue(NO_CONTENT)
  const pane = setup()
  pane.paste.keyboard()
  await vi.waitFor(() => expect(ui.performNativePaste).toHaveBeenCalledOnce())
  pane.restart()
  ui.readClipboardPasteContent.mockResolvedValue({ ...NO_CONTENT, text: 'late' })
  // The keydown suppresses same-task native pastes; main's reply lands in a later one.
  await new Promise((resolve) => setTimeout(resolve, 0))
  pane.paste['paste event']()
  await vi.waitFor(() => expect(pane.errors.length + pane.delivered.length).toBe(1))
  expect(pane.delivered).toEqual([])
})
