// @vitest-environment happy-dom
import { useState } from 'react'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import type { Editor } from '@tiptap/core'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GitHubMarkdownComposer } from './GitHubMarkdownComposer'

vi.mock('@/lib/keyboard/shortcut-platform', () => ({ getShortcutPlatform: () => 'darwin' }))

beforeEach(() =>
  vi.stubGlobal('api', {
    ui: { setMarkdownEditorFocused: vi.fn(), onRichMarkdownContextCommand: () => vi.fn() }
  })
)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** Types `typed` at the start of whichever surface the composer shows; returns the last value it reported. */
async function typeAtStart(body: string, typed: string) {
  const onChange = vi.fn<(value: string) => void>()
  const { container } = render(
    <GitHubMarkdownComposer value={body} onChange={onChange} placeholder="Description" />
  )
  await act(async () => {})
  const textarea = container.querySelector('textarea')
  const rich = container.querySelector<HTMLElement & { editor?: Editor }>('.ProseMirror')
  act(() => {
    if (textarea) {
      fireEvent.change(textarea, { target: { value: typed + body } })
    } else {
      rich?.editor?.commands.insertContentAt(1, typed)
    }
  })
  return { value: onChange.mock.calls.at(-1)?.[0], textarea, rich }
}

it('keeps footnotes intact when a description with them is edited', async () => {
  const body = 'A bounded[^1] change.\n\n[^1]: Limited to the composer.'
  const { value } = await typeAtStart(body, 'Now ')

  expect(value).toBe(`Now ${body}`)
})

// GitHub has no front matter: the rich editor would rewrite a footnote inside a leading `---` block too.
it('keeps footnotes intact inside a leading --- block', async () => {
  const body = '---\nText[^1].\n\n[^1]: note\n---\nBody'
  const { value, textarea } = await typeAtStart(body, 'Now ')

  expect(textarea).not.toBeNull()
  expect(value).toBe(`Now ${body}`)
})

it('still edits a plain description in the rich editor', async () => {
  const { value, textarea, rich } = await typeAtStart('A **plain** description.', 'Now ')

  expect(textarea).toBeNull()
  expect(rich).not.toBeNull()
  expect(value).toBe('Now A **plain** description.')
})

it('submits once when the source composer sits inside a form that also handles the shortcut', async () => {
  const submit = vi.fn()
  const surroundingSubmit = vi.fn()
  const { container } = render(
    <div onKeyDown={surroundingSubmit}>
      <GitHubMarkdownComposer
        value={'Text[^1].\n\n[^1]: note'}
        onChange={vi.fn()}
        placeholder="Description"
        onSubmitShortcut={submit}
      />
    </div>
  )
  await act(async () => {})
  const textarea = container.querySelector('textarea')

  expect(textarea).not.toBeNull()
  fireEvent.keyDown(textarea!, { key: 'Enter', metaKey: true })

  expect(submit).toHaveBeenCalledTimes(1)
  expect(surroundingSubmit).not.toHaveBeenCalled()
})

/** A parent that owns the text like the real dialogs do; `submitted` is what its submit handler reads. */
function renderOwned(initial: string) {
  const submitted: string[] = []
  const changes: string[] = []
  let replace: (value: string) => void = () => {}
  function Owner() {
    const [value, setValue] = useState(initial)
    replace = setValue
    return (
      <GitHubMarkdownComposer
        value={value}
        onChange={(next) => {
          changes.push(next)
          setValue(next)
        }}
        placeholder="Description"
        onSubmitShortcut={() => submitted.push(value)}
      />
    )
  }
  const { container } = render(<Owner />)
  const rich = () => container.querySelector<HTMLElement & { editor: Editor }>('.ProseMirror')!
  return {
    changes,
    submitted,
    replace: (value: string) => act(() => replace(value)),
    type: (text: string) =>
      act(() => {
        rich().editor.commands.insertContentAt(1, text)
      }),
    submit: () => act(() => void fireEvent.keyDown(rich(), { key: 'Enter', metaKey: true }))
  }
}

it.each([
  ['bullet style and soft breaks', '* one\n* two\n\nline a\nline b'],
  ['a numbered line inside listed code', '1. a\n\n   ```\n   1. one\n   ```\n2. b'],
  ['a list item that opens with a fence', '1. ```\n   x\n   ```\n2. b'],
  ['a list item that opens with a table', '1. | a |\n   |---|\n   | 1 |\n2. b'],
  ['a list item that opens with a quote', '1. > q\n2. b'],
  ['dollar signs', '* $300 and $400, $HOME and $PATH, https://x.dev/$1/$2, $x^2$'],
  ['CRLF', '* one\r\n* two\r\nnext\r\n']
])('submits %s as it was stored, with only the edit added', async (_, rest) => {
  const eol = rest.includes('\r\n') ? '\r\n' : '\n'
  const body = `Intro${eol}${eol}${rest}`
  const composer = renderOwned(body)
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  expect(composer.changes).toEqual([])

  composer.type('One ')
  composer.submit()
  composer.type('Two ')
  composer.submit()

  expect(composer.submitted).toEqual([`One ${body}`, `Two One ${body}`])
})

it('starts from the new text after the owner replaces or clears it', async () => {
  const composer = renderOwned('First\n\n* one')
  await act(async () => {})
  composer.type('A ')
  composer.replace('Second\n\n+ two')
  composer.type('B ')
  composer.submit()
  composer.replace('')
  composer.type('Third')
  composer.submit()

  expect(composer.submitted).toEqual(['B Second\n\n+ two', 'Third'])
})
