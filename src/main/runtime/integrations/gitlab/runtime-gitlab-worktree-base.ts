export type RuntimeGitLabWorktreeBaseArgs = {
  repoSelector: string
  mrIid: number
  sourceBranch?: string
  targetBranch?: string
  isCrossRepository?: boolean
  /** The user creating from the MR: it may start a stopped WSL distro. */
  wakeWslDistro?: boolean
}
