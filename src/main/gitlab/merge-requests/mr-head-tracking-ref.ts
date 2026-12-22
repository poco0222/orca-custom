import type { Repo } from '../../../shared/repository/repo-types'

type LocalGitExecOptions = {
  cwd: string
  wslDistro?: string
}

export async function fetchGitLabMergeRequestHeadRef(
  _repo: { path: string } & Pick<Repo, 'connectionId' | 'executionHostId'>,
  _remote: string,
  _mrIid: number,
  _options: { localGitExecOptions?: LocalGitExecOptions } = {}
): Promise<string> {
  throw new Error('GitLab is not supported in this build.')
}
