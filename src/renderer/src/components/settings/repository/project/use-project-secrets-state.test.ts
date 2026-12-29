// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Project } from '../../../../../../shared/project/project-types'
import type { ProjectSecretBindingSummary } from '../../../../../../shared/project/secrets/project-secret-types'
import type * as RuntimeRpcCall from '@/runtime/rpc/calls/runtime-rpc-call'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useAppStore } from '@/store/index'
import { useProjectSecretsState } from './use-project-secrets-state'

vi.mock('@/runtime/rpc/calls/runtime-rpc-call', async (importOriginal) => ({
  ...(await importOriginal<typeof RuntimeRpcCall>()),
  callRuntimeRpc: vi.fn()
}))

const originalApi = window.api
const originalSetups = useAppStore.getState().projectHostSetups

const project: Project = {
  id: 'project-secrets',
  displayName: 'Secrets',
  badgeColor: '#000',
  kind: 'folder',
  sourceRepoIds: [],
  createdAt: 0,
  updatedAt: 0
}

function stubListSecretBindings(error: Error): void {
  Object.defineProperty(window, 'api', {
    value: {
      ...originalApi,
      projects: {
        ...originalApi?.projects,
        listSecretBindings: vi.fn().mockRejectedValue(error)
      }
    },
    configurable: true,
    writable: true
  })
}

afterEach(() => {
  cleanup()
  vi.mocked(callRuntimeRpc).mockReset()
  useAppStore.setState({ projectHostSetups: originalSetups })
  Object.defineProperty(window, 'api', {
    value: originalApi,
    configurable: true,
    writable: true
  })
})

it('shows the bare reason when listing bindings fails across IPC', async () => {
  stubListSecretBindings(
    new Error(
      "Error invoking remote method 'projects:listSecretBindings': Error: Secret store is locked"
    )
  )
  const { result } = renderHook(() => useProjectSecretsState(project, null))
  await waitFor(() => expect(result.current.checkError).toBe('Secret store is locked'))
  expect(result.current.hostUnsupported).toBe(false)
})

const AWS_EDIT = {
  projectId: project.id,
  name: 'API_KEY',
  kind: 'aws-secrets-manager',
  secretId: 'prod/app'
} as const
const OP_EDIT = {
  projectId: project.id,
  name: 'API_KEY',
  kind: 'onepassword',
  reference: 'op://vault/item/field'
} as const

async function openRemoteHost(binding: ProjectSecretBindingSummary) {
  const writes: { method: string; params: unknown }[] = []
  vi.mocked(callRuntimeRpc).mockImplementation(async (_target, method, params) => {
    if (method === 'project.listSecretBindings') {
      return { bindings: [binding] }
    }
    writes.push({ method, params })
    return { binding }
  })
  useAppStore.setState({
    projectHostSetups: [
      {
        id: 'setup',
        projectId: project.id,
        hostId: 'runtime:remote',
        repoId: 'repo',
        path: '/srv/app',
        displayName: 'app',
        setupState: 'ready',
        setupMethod: 'imported-existing-folder',
        createdAt: 0,
        updatedAt: 0
      }
    ]
  })
  const remoteProject: Project = {
    ...project,
    config: {
      secretConnectors: {
        awsSecretsManager: { enabled: true, region: 'us-east-1', localProfile: 'team' },
        onepassword: { enabled: true, account: 'team' }
      }
    }
  }
  const { result } = renderHook(() => useProjectSecretsState(remoteProject, null))
  await waitFor(() => expect(result.current.bindings).toEqual([binding]))
  return { result, writes }
}

it.each([AWS_EDIT, OP_EDIT])(
  'refuses to edit a $kind binding whose settings an older host cannot report',
  async (edit) => {
    const { result, writes } = await openRemoteHost({
      name: 'API_KEY',
      kind: edit.kind,
      updatedAt: 1
    })
    await act(async () => {
      await expect(result.current.saveBinding(edit)).rejects.toThrow(
        'Update Orca there, or clear the value'
      )
    })
    expect(writes).toEqual([])
  }
)

it('lets an older host switch a binding to another provider', async () => {
  const { result, writes } = await openRemoteHost({
    name: 'API_KEY',
    kind: 'onepassword',
    updatedAt: 1
  })
  await act(() => result.current.saveBinding(AWS_EDIT))
  expect(writes.map((write) => write.method)).toEqual([
    'project.update',
    'project.setSecretBinding'
  ])
  expect(writes[1]?.params).toEqual({ ...AWS_EDIT, profile: 'team' })
})

it('keeps host-only settings on edit but not when a new secret reuses the name', async () => {
  const { result, writes } = await openRemoteHost({
    name: 'API_KEY',
    kind: 'aws-secrets-manager',
    region: 'eu-west-1',
    updatedAt: 1
  })
  await act(() => result.current.saveBinding(AWS_EDIT))
  expect(writes[1]?.params).toEqual(AWS_EDIT)
  await act(() => result.current.saveBinding(AWS_EDIT, { isNewSecret: true }))
  expect(writes[3]?.params).toEqual({ ...AWS_EDIT, region: '', profile: '' })
})
