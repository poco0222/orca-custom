// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ProjectSecretBindingDialog } from './ProjectSecretBindingDialog'

afterEach(cleanup)

it('shows the bare reason when saving a binding fails across IPC', async () => {
  const onSave = vi
    .fn()
    .mockRejectedValue(
      new Error(
        "Error invoking remote method 'projects:setSecretBinding': Error: 1Password reference must start with op://"
      )
    )
  render(
    <ProjectSecretBindingDialog
      open
      mode="create"
      projectId="project-secrets"
      hostLabel="This device"
      hasExistingBinding={false}
      onOpenChange={vi.fn()}
      onSave={onSave}
      onRequestProviderSetup={vi.fn()}
    />
  )
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'API_KEY' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add secret' }))
  expect(await screen.findByText('1Password reference must start with op://')).toBeTruthy()
  expect(screen.queryByText(/Error invoking remote method/)).toBeNull()
})

it('sends the AWS region only when the user changed it', async () => {
  const onSave = vi.fn().mockResolvedValue(undefined)
  render(
    <ProjectSecretBindingDialog
      open
      mode="edit"
      projectId="project-secrets"
      secretName="API_KEY"
      hostLabel="This device"
      hasExistingBinding
      connectors={{
        awsSecretsManager: { enabled: true, region: 'us-east-1', localProfile: 'team' }
      }}
      initialKind="aws-secrets-manager"
      initialReference="prod/app#token"
      initialRegion="eu-west-1"
      onOpenChange={vi.fn()}
      onSave={onSave}
      onRequestProviderSetup={vi.fn()}
    />
  )
  fireEvent.click(screen.getByRole('button', { name: 'Options' }))
  const region = screen.getByLabelText<HTMLInputElement>('AWS region (optional)')
  expect(region.value).toBe('eu-west-1')

  const save = async (): Promise<unknown> => {
    onSave.mockClear()
    await waitFor(() =>
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(false)
    )
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    return onSave.mock.calls[0]?.[0].binding
  }
  const unchanged = {
    projectId: 'project-secrets',
    name: 'API_KEY',
    kind: 'aws-secrets-manager',
    secretId: 'prod/app',
    jsonKey: 'token'
  }
  expect(await save()).toEqual(unchanged)
  fireEvent.change(region, { target: { value: ' ap-south-1 ' } })
  expect(await save()).toEqual({ ...unchanged, region: 'ap-south-1' })
  fireEvent.change(region, { target: { value: '' } })
  expect(await save()).toEqual({ ...unchanged, region: '' })
})
