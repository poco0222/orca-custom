import { describe, expect, it } from 'vitest'
import { faceIndexes } from '@/components/sidebar/faces/face-index'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { folderWorkspaceToWorktree } from '../../../../../../shared/folder-workspaces/folder-workspace-worktree'
import { folderWorkspaceFaceEntries } from './worktree-card-face'

describe('folderWorkspaceFaceEntries', () => {
  it('keys each project group by the ids its cards carry, with creation times', () => {
    const folders = [
      makeFolderWorkspace({ id: 'a', projectGroupId: 'g1', createdAt: 30 }),
      makeFolderWorkspace({ id: 'b', projectGroupId: 'g2', createdAt: 10 }),
      makeFolderWorkspace({ id: 'c', projectGroupId: 'g1', createdAt: 20 })
    ]
    const entries = folderWorkspaceFaceEntries(folders, 'g1')
    expect(entries).toEqual([
      { id: folderWorkspaceToWorktree(folders[0]).id, time: 30 },
      { id: folderWorkspaceToWorktree(folders[2]).id, time: 20 }
    ])
    // Rows of one group share the cached catalog, so its faces are computed once.
    expect(folderWorkspaceFaceEntries(folders, 'g1')).toBe(entries)
    const faces = faceIndexes('workspace', entries)
    expect(faces.get(folderWorkspaceToWorktree(folders[0]).id)).not.toBe(
      faces.get(folderWorkspaceToWorktree(folders[2]).id)
    )
  })
})
