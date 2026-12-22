import { describe, expect, it } from 'vitest'
import { parseWorkspaceAttachmentInput } from './worktree-attachment-editing'

function readReference(url: string): string | null {
  const item = parseWorkspaceAttachmentInput(url, 'github-pr')
  return item && `${item.provider} ${item.type} ${item.number}`
}

describe('parseWorkspaceAttachmentInput', () => {
  it('reads a review link copied from one of the review tabs', () => {
    expect(
      [
        'https://github.com/o/r/pull/12/files',
        'https://codeberg.org/o/r/pulls/12/files',
        'https://gitlab.com/o/r/-/merge_requests/3'
      ].map(readReference)
    ).toEqual(['github pr 12', 'gitea pr 12', null])
  })
})
