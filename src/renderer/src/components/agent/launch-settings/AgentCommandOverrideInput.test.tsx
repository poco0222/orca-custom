// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AgentCommandOverrideInput } from './AgentLaunchDefaultsEditor'

afterEach(cleanup)

function editCommand(value: string) {
  const save = vi.fn<(value: string) => void>()
  render(
    <AgentCommandOverrideInput defaultCmd="claude" cmdOverride="my-claude" onSaveOverride={save} />
  )
  const field = screen.getByRole<HTMLInputElement>('textbox', { name: 'Command' })
  field.focus()
  fireEvent.change(field, { target: { value } })
  return { field, save }
}

it.each(['other-claude', ''])('drops %j on Escape without saving it', (value) => {
  const { field, save } = editCommand(value)
  fireEvent.keyDown(field, { key: 'Escape' })
  expect(document.activeElement).not.toBe(field)
  expect(field.value).toBe('my-claude')
  expect(save).not.toHaveBeenCalled()
})

it('saves once on Enter, once on blur, and not on an IME key', () => {
  const { field, save } = editCommand('other-claude')
  for (const key of ['Enter', 'Escape']) {
    fireEvent.keyDown(field, { key, keyCode: 229 })
  }
  expect(save).not.toHaveBeenCalled()
  expect(field.value).toBe('other-claude')

  fireEvent.keyDown(field, { key: 'Enter' })
  expect(save.mock.calls).toEqual([['other-claude']])

  field.focus()
  fireEvent.change(field, { target: { value: 'third-claude' } })
  field.blur()
  expect(save.mock.calls).toEqual([['other-claude'], ['third-claude']])
})
