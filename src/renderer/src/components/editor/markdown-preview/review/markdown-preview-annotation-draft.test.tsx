// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it } from 'vitest'
import type { MarkdownPreviewFoundation } from '../surface/use-markdown-preview-foundation'
import type { MarkdownPreviewReviewActions } from './use-markdown-preview-review-actions'
import { useMarkdownPreviewAnnotationRenderers } from './use-markdown-preview-annotation-renderers'

afterEach(cleanup)

const settleSave: ((saved: boolean) => void)[] = []
const annotationSelectionRef = { current: null }

function Preview(): React.JSX.Element {
  const [activeAnnotationBlockKey, setActiveAnnotationBlockKey] = useState<string | null>(null)
  const foundation: Partial<MarkdownPreviewFoundation> = {
    commentOwner: {
      kind: 'folder',
      worktreeId: 'wt',
      executionHostId: 'local',
      runtimeEnvironmentId: null
    },
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the renderers read only the worktree id.
    sourceWorktree: { id: 'wt' } as MarkdownPreviewFoundation['sourceWorktree'],
    sourceRelativePath: 'note.md',
    activeAnnotationBlockKey,
    setActiveAnnotationBlockKey,
    annotationSelectionRef,
    addDiffComment: (_owner, input) =>
      new Promise((resolve) => {
        settleSave.push((saved) => resolve(saved ? { ...input, id: 'saved', createdAt: 1 } : null))
      })
  }
  const reviewActions: Partial<MarkdownPreviewReviewActions> = {
    getMarkdownCommentsForRange: () => [],
    handleAnnotatedMarkdownBlockClick: () => {}
  }
  const { wrapAnnotatedBlock } = useMarkdownPreviewAnnotationRenderers({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: with no saved notes only the fields above are read.
    foundation: foundation as MarkdownPreviewFoundation,
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: with no saved notes only the callbacks above are called.
    reviewActions: reviewActions as MarkdownPreviewReviewActions,
    filePath: '/repo/note.md',
    content: 'one\n\ntwo\n',
    markdownAnnotationsEnabled: true
  })
  const block = (line: number, text: string): React.ReactNode =>
    wrapAnnotatedBlock('p', { position: { start: { line }, end: { line } } }, <p>{text}</p>)
  return (
    <>
      {block(1, 'one')}
      {block(3, 'two')}
    </>
  )
}

function addButton(block: number): HTMLElement {
  return screen.getAllByTitle('Add note')[block]
}

function type(text: string): void {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } })
}

function submitFirstNote(): (saved: boolean) => Promise<void> {
  render(<Preview />)
  fireEvent.click(addButton(0))
  type('first')
  fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Enter' })
  const settle = settleSave.pop()
  if (!settle) {
    throw new Error('the first note was not submitted')
  }
  return async (saved) => {
    await act(async () => settle(saved))
  }
}

it('closes the composer once its note is saved and keeps the draft when the save fails', async () => {
  const settle = submitFirstNote()
  await settle(true)
  expect(screen.queryByRole('textbox')).toBeNull()
  cleanup()

  const settleFailure = submitFirstNote()
  await settleFailure(false)
  expect(screen.getByRole('textbox')).toHaveProperty('value', 'first')
})

it.each([
  ['in another block', () => fireEvent.click(addButton(1))],
  [
    'in the same block after reopening it',
    () => {
      fireEvent.click(addButton(0))
      fireEvent.click(addButton(0))
    }
  ],
  ['in the composer that is still saving', () => {}]
])('keeps text typed %s when an earlier note finishes saving', async (_name, moveOn) => {
  const settle = submitFirstNote()
  moveOn()
  type('second draft')
  await settle(true)

  expect(screen.getByRole('textbox')).toHaveProperty('value', 'second draft')
})
