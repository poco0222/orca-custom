import { unlink } from 'node:fs/promises'
import { inCredentialFileOrder } from '../../credentials/credential-file-io'
import { getWorkspaceLoginPath } from './linear-credential-paths'

export async function clearWorkspaceLogin(workspaceId: string): Promise<void> {
  const path = getWorkspaceLoginPath(workspaceId)
  await inCredentialFileOrder(`${path}.mutation`, async () => {
    try {
      await unlink(path)
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        throw error
      }
    }
  })
}

export async function keepConnectedLinearLogin(): Promise<never> {
  throw new Error('Linear is unavailable in this build.')
}
