import { describe, expect, it, vi } from 'vitest'
import { folderWorkspaceKey } from '../../../../../../shared/workspace/identity/workspace-scope'
import { resolveAiVaultSessionLaunchTarget } from '@/components/right-sidebar/ai-vault/session-actions/ai-vault-session-launch-target'
import type { AiVaultResumePlatformState } from './ai-vault-resume-platform'
import { buildAiVaultResumeStartupForWorktree } from './ai-vault-resume-command'

vi.mock('@/lib/workspace/creation/new-workspace', () => ({ CLIENT_PLATFORM: 'win32' }))

const WORKSPACE = folderWorkspaceKey('scratch')
const DSH_TRANSCRIPT_TAIL = '.dsh\\sessions\\--repo--\\01a2\\session.v4.jsonl.zstd'
const UBUNTU_TRANSCRIPT = `\\\\wsl.localhost\\Ubuntu\\home\\me\\${DSH_TRANSCRIPT_TAIL}`
const LEGACY_WSL_TRANSCRIPT = `\\\\wsl$\\Ubuntu\\home\\me\\${DSH_TRANSCRIPT_TAIL}`
const DEBIAN_TRANSCRIPT = `\\\\wsl.localhost\\Debian\\home\\me\\${DSH_TRANSCRIPT_TAIL}`
const WINDOWS_TRANSCRIPT = `C:\\Users\\me\\${DSH_TRANSCRIPT_TAIL}`

function stateWithShell(
  terminalWindowsShell: string,
  options?: { terminalWindowsWslDistro?: string | null; multiRepo?: boolean }
): AiVaultResumePlatformState {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a folder workspace reads only these fields.
  return {
    activeRepoId: null,
    activeWorktreeId: WORKSPACE,
    folderWorkspaces: [
      {
        id: 'scratch',
        projectGroupId: 'group',
        name: 'scratch',
        folderPath: 'C:\\Users\\me\\scratch',
        linkedTask: null,
        comment: '',
        isArchived: false,
        isUnread: false
      }
    ],
    projectGroups: [{ id: 'group', parentGroupId: null }],
    projects: [],
    repos: options?.multiRepo
      ? [
          { id: 'repo-a', path: 'C:\\Users\\me\\a', projectGroupId: 'group' },
          { id: 'repo-b', path: 'C:\\Users\\me\\b', projectGroupId: 'group' }
        ]
      : [],
    worktreesByRepo: {},
    settings: {
      terminalWindowsShell,
      terminalWindowsWslDistro: options?.terminalWindowsWslDistro ?? null
    }
  } as unknown as AiVaultResumePlatformState
}

function resumeStartup(terminalWindowsShell: string, filePath: string) {
  return buildAiVaultResumeStartupForWorktree({
    state: stateWithShell(terminalWindowsShell),
    worktreeId: WORKSPACE,
    session: { agent: 'dsh', sessionId: '01a2', cwd: '/home/me/repo', codexHome: null, filePath }
  })
}

describe('resuming from a Windows folder workspace', () => {
  it('translates WSL UNC transcripts to Linux paths and admits launch when tabs open WSL', () => {
    const state = stateWithShell('wsl.exe')
    expect(
      resolveAiVaultSessionLaunchTarget({
        sessionFilePath: UBUNTU_TRANSCRIPT,
        activeWorktreeId: WORKSPACE,
        targetState: state
      })
    ).toEqual({ status: 'ready', worktreeId: WORKSPACE })
    for (const [shell, transcript] of [
      ['wsl.exe', UBUNTU_TRANSCRIPT],
      [' C:\\Windows\\System32\\WSL.EXE ', LEGACY_WSL_TRANSCRIPT]
    ]) {
      const startup = resumeStartup(shell, transcript)
      expect(startup.command).toBe(
        "DSH_HOME='/home/me/.dsh' dsh-tui . '--backend=dsh' '--resume' '01a2'"
      )
      expect(startup.env?.DSH_HOME).toBe('/home/me/.dsh')
    }
  })

  it('hands Antigravity the full Linux transcript path in the configured WSL distro', () => {
    for (const uncRoot of ['\\\\wsl.localhost', '\\\\wsl$']) {
      const { command } = buildAiVaultResumeStartupForWorktree({
        state: stateWithShell('wsl.exe', { terminalWindowsWslDistro: 'Ubuntu' }),
        worktreeId: WORKSPACE,
        session: {
          agent: 'antigravity',
          sessionId: '01a2',
          cwd: '/home/me/repo',
          codexHome: null,
          filePath: `${uncRoot}\\Ubuntu\\home\\me\\.gemini\\antigravity-ide\\brain\\01a2\\.system_generated\\logs\\transcript_full.jsonl`
        }
      })
      expect(command).toContain(
        'transcript at "/home/me/.gemini/antigravity-ide/brain/01a2/.system_generated/logs/transcript_full.jsonl".'
      )
    }
  })

  it('enforces the configured terminal WSL distro across standalone and multi-repo folders', () => {
    for (const multiRepo of [false, true]) {
      const state = stateWithShell('wsl.exe', {
        terminalWindowsWslDistro: 'Ubuntu',
        multiRepo
      })
      expect(
        resolveAiVaultSessionLaunchTarget({
          sessionFilePath: UBUNTU_TRANSCRIPT,
          activeWorktreeId: WORKSPACE,
          targetState: state
        }).status
      ).toBe('ready')
      expect(
        resolveAiVaultSessionLaunchTarget({
          sessionFilePath: DEBIAN_TRANSCRIPT,
          activeWorktreeId: WORKSPACE,
          targetState: state
        }).status
      ).toBe('unsupported')
      expect(
        resolveAiVaultSessionLaunchTarget({
          sessionFilePath: WINDOWS_TRANSCRIPT,
          activeWorktreeId: WORKSPACE,
          targetState: state
        }).status
      ).toBe('unsupported')
    }
  })

  it('keeps native Windows eligibility when a local-pinned folder resolves one local windows-host repo alongside an SSH repo', () => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a folder workspace reads only these fields.
    const state = {
      activeRepoId: null,
      activeWorktreeId: WORKSPACE,
      folderWorkspaces: [
        {
          id: 'scratch',
          projectGroupId: 'group',
          name: 'scratch',
          folderPath: 'C:\\Users\\me\\scratch',
          executionHostId: 'local',
          linkedTask: null,
          comment: '',
          isArchived: false,
          isUnread: false
        }
      ],
      projectGroups: [{ id: 'group', parentGroupId: null }],
      projects: [
        {
          id: 'proj-local',
          sourceRepoIds: ['repo-local'],
          localWindowsRuntimePreference: { kind: 'windows-host' }
        }
      ],
      repos: [
        { id: 'repo-local', path: 'C:\\Users\\me\\local', projectGroupId: 'group' },
        {
          id: 'repo-ssh',
          path: '/srv/remote',
          projectGroupId: 'group',
          executionHostId: 'ssh:remote'
        }
      ],
      worktreesByRepo: {},
      settings: {
        terminalWindowsShell: 'wsl.exe',
        terminalWindowsWslDistro: 'Ubuntu'
      }
    } as unknown as AiVaultResumePlatformState

    expect(
      resolveAiVaultSessionLaunchTarget({
        sessionFilePath: WINDOWS_TRANSCRIPT,
        activeWorktreeId: WORKSPACE,
        targetState: state
      }).status
    ).toBe('ready')
    expect(
      resolveAiVaultSessionLaunchTarget({
        sessionFilePath: UBUNTU_TRANSCRIPT,
        activeWorktreeId: WORKSPACE,
        targetState: state
      }).status
    ).toBe('unsupported')
  })

  it('keeps the UNC path and rejects WSL launch targets when tabs open PowerShell or Git Bash', () => {
    // Git Bash double-quotes each backslash so sh and fish both read it literally.
    const homePins = {
      'powershell.exe': {
        current: String.raw`$env:DSH_HOME='\\wsl.localhost\Ubuntu\home\me\.dsh'; dsh-tui `,
        legacy: String.raw`$env:DSH_HOME='\\wsl$\Ubuntu\home\me\.dsh'; dsh-tui `
      },
      'git-bash': {
        current: String.raw`DSH_HOME="\\""\\"'wsl.localhost'"\\"'Ubuntu'"\\"'home'"\\"'me'"\\"'.dsh' dsh-tui `,
        legacy: String.raw`DSH_HOME="\\""\\"'wsl$'"\\"'Ubuntu'"\\"'home'"\\"'me'"\\"'.dsh' dsh-tui `
      }
    }
    for (const [shell, pins] of Object.entries(homePins)) {
      const current = resumeStartup(shell, UBUNTU_TRANSCRIPT)
      expect(current.command.startsWith(pins.current), current.command).toBe(true)
      expect(current.env?.DSH_HOME).toBe('\\\\wsl.localhost\\Ubuntu\\home\\me\\.dsh')
      const legacy = resumeStartup(shell, LEGACY_WSL_TRANSCRIPT)
      expect(legacy.command.startsWith(pins.legacy), legacy.command).toBe(true)
      expect(legacy.env?.DSH_HOME).toBe('\\\\wsl$\\Ubuntu\\home\\me\\.dsh')
      expect(
        resolveAiVaultSessionLaunchTarget({
          sessionFilePath: UBUNTU_TRANSCRIPT,
          activeWorktreeId: WORKSPACE,
          targetState: stateWithShell(shell)
        }).status
      ).toBe('unsupported')
    }
  })
})
