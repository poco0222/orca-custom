import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppState } from '@/store/types'
import { useAppStore } from '@/store/index'
import { makeAutomation } from '../../components/automations/automations-page-fixtures'
import {
  automationRunSetupReview,
  confirmAutomationSaveSetup
} from '../../components/automations/authoring/automation-setup-review'
import { confirmWorkspaceSetupDecision } from '../../lib/workspace/creation/setup/workspace-setup-trust'
import { isDesktopHookRepoTrusted } from './hook-script-confirmation'

function stateWith(kind: 'git' | 'folder', trust: AppState['trustedOrcaHooks']): AppState {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the trust check reads only repos, projectGroups and trustedOrcaHooks.
  return {
    repos: [{ id: 'r1', path: '/projects/shared', displayName: 'shared', kind }],
    projectGroups: [],
    trustedOrcaHooks: trust
  } as unknown as AppState
}

const setupApproved = { r1: { setup: { contentHash: 'h', approvedAt: 1 } } }

describe('isDesktopHookRepoTrusted', () => {
  it('a setup approval does not approve a folder archive', () => {
    expect(
      isDesktopHookRepoTrusted(stateWith('folder', setupApproved), 'r1', 'workspace', 'archive')
    ).toBe(false)
    expect(
      isDesktopHookRepoTrusted(stateWith('git', setupApproved), 'r1', 'workspace', 'archive')
    ).toBe(true)
    const all = { r1: { ...setupApproved.r1, all: { approvedAt: 1 } } }
    expect(isDesktopHookRepoTrusted(stateWith('folder', all), 'r1', 'workspace', 'archive')).toBe(
      true
    )
  })
})

describe('desktop setup approval', () => {
  const SCRIPT = 'echo fixture'
  const HASH = 'd1c14b5d0a82d735762af44c27b4d28cccd066c56c44226696e267023cde858c'
  const inspect = vi.fn()

  /** `answer` null fails the test if a prompt opens. */
  function promptingState(
    trust: AppState['trustedOrcaHooks'],
    answer: 'run' | 'trust' | 'skip' | null,
    executionHostId?: string
  ) {
    const state = stateWith('git', trust)
    if (executionHostId) {
      Object.assign(state.repos[0], { executionHostId })
    }
    const shown: unknown[] = []
    state.openModal = (_modal, data) => {
      if (answer === null) {
        throw new Error('unexpected approval prompt')
      }
      shown.push(data?.scriptContent)
      if (typeof data?.onResolve === 'function') {
        data.onResolve(answer)
      }
    }
    return { state, shown }
  }
  const create = (state: AppState, decision: 'run' | 'skip' | 'inherit' = 'run') =>
    confirmWorkspaceSetupDecision(state, 'r1', decision, 'local', () => false)
  const approvedAs = (contentHash: string, previousContentHashes?: string[]) => ({
    r1: {
      setup: { contentHash, approvedAt: 1, ...(previousContentHashes && { previousContentHashes }) }
    }
  })
  const save = (state: AppState, setupTrustHash?: string) => {
    vi.spyOn(useAppStore, 'getState').mockReturnValue(state)
    return confirmAutomationSaveSetup(
      {
        local: { editingRowKey: null, targetEdited: setupTrustHash === undefined },
        list: { visibleRows: [] }
      },
      {
        prompt: true,
        repoId: 'r1',
        hostId: 'local',
        baseBranch: 'main',
        setupDecision: 'run',
        automation: setupTrustHash
          ? makeAutomation({ projectId: 'r1', setupDecision: 'run', setupTrustHash })
          : null
      }
    )
  }

  beforeEach(() => {
    inspect.mockResolvedValue({
      status: 'ok',
      hasHooks: true,
      hooks: { scripts: { setup: SCRIPT } }
    })
    vi.stubGlobal('window', { api: { hooks: { check: inspect } } })
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('prompts again when approved commands changed, and Run once covers only those shown', async () => {
    const { state, shown } = promptingState(approvedAs('older'), 'run')
    expect(await create(state)).toEqual({
      setupDecision: 'run',
      trustDecision: 'run',
      approvedSetupHash: HASH
    })
    expect(shown).toEqual([SCRIPT])
  })

  it('skips changed commands the user declines', async () => {
    const { state } = promptingState(approvedAs('older'), 'skip')
    expect(await create(state)).toEqual({ setupDecision: 'skip', trustDecision: 'skip' })
  })

  it('an approval of another script does not approve setup', async () => {
    const { state, shown } = promptingState({ r1: { archive: setupApproved.r1.setup } }, 'run')
    await create(state)
    expect(shown).toEqual([SCRIPT])
  })

  it('does not prompt for unchanged, always-trusted or skipped setup', async () => {
    expect(await create(promptingState(approvedAs('newer', [HASH]), null).state)).toEqual({
      setupDecision: 'run',
      trustDecision: 'run',
      approvedSetupHash: HASH,
      approvedSetupHashes: ['newer']
    })
    const always = promptingState({ r1: { all: { approvedAt: 1 } } }, null).state
    expect(await create(always)).toEqual({ setupDecision: 'run', trustDecision: 'run' })
    expect(await create(promptingState({}, null).state, 'skip')).toEqual({ setupDecision: 'skip' })
  })

  it('binds a fresh Always trust to the commands shown', async () => {
    expect(await create(promptingState({}, 'trust').state)).toMatchObject({
      approvedSetupHash: HASH
    })
  })

  it('leaves a failed inspection to the host check against earlier approvals', async () => {
    inspect.mockResolvedValue({ status: 'error' })
    expect(await create(promptingState(approvedAs('a', ['b']), null).state)).toEqual({
      setupDecision: 'run',
      approvedSetupHash: 'a',
      approvedSetupHashes: ['b']
    })
    expect(await create(promptingState({}, null).state)).toMatchObject({ setupDecision: 'skip' })
  })

  it('sends a VM host the hash it needs under Always trust', async () => {
    const { state } = promptingState({ r1: { all: { approvedAt: 1 } } }, null)
    const createVm = () =>
      confirmWorkspaceSetupDecision(
        state,
        'r1',
        'run',
        'local',
        () => false,
        undefined,
        undefined,
        'vm'
      )
    expect(await createVm()).toMatchObject({ setupDecision: 'run', approvedSetupHash: HASH })
    // Uninspected commands get no approval; the host decides.
    inspect.mockResolvedValue({ status: 'error' })
    expect(await createVm()).toEqual({ setupDecision: 'run', trustDecision: 'run' })
  })

  it('does not turn revocable project approval into a permanent automation pin', async () => {
    const { state } = promptingState(approvedAs(HASH), null)
    expect(await save(state)).toMatchObject({
      trust: { decision: 'run' },
      setupTrustHash: undefined
    })
    expect((await save(state, 'original')).setupTrustHash).toBe('original')
  })

  it('does not save an automation whose setup could not be checked', async () => {
    inspect.mockResolvedValue({ status: 'error' })
    await expect(save(promptingState({}, null).state)).rejects.toThrow()
  })

  it('offers review of an unpinned skip until its host trusts that content', () => {
    const automation = makeAutomation({
      projectId: 'r1',
      workspaceMode: 'new_per_run',
      setupDecision: 'run'
    })
    const content = { contentHash: HASH, scriptContent: SCRIPT }
    const review = (trust: AppState['trustedOrcaHooks'], hostId?: string) => {
      vi.spyOn(useAppStore, 'getState').mockReturnValue(promptingState(trust, null, hostId).state)
      return automationRunSetupReview(automation, { skipped: true, content })
    }
    expect(review(approvedAs('older'))).toEqual({ content })
    expect(review(approvedAs(HASH))).toBe('approved')
    // A paired host can't read this desktop's trust.
    expect(review(approvedAs(HASH), 'runtime:paired')).toEqual({ content })
  })
})
