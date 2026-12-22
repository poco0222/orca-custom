import type { GitExecOptions } from '../git-exec-options'
export type GlabExecOptions = Omit<GitExecOptions, 'cwd'> & {
  cwd?: string
  wslDistro?: string
  idempotent?: boolean
  allowDefaultWslFallback?: boolean
}

// Legacy IPC callers must fail without launching a local or WSL process.
export async function glabExecFileAsync(
  _args: string[],
  _options: GlabExecOptions = {}
): Promise<{ stdout: string; stderr: string }> {
  throw new Error('GitLab is not supported in this build.')
}
