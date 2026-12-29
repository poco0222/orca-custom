import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ProjectSecretBindingSet } from '../../../shared/rpc-contract/projects/project-runtime-params'
import { HostProjectSecretBindingStore } from './host-project-secret-binding-store'

const SSH_ID = 'git:ssh.bitbucket.org/ws/repo'
const ID = 'git:bitbucket.org/ws/repo'

function hostEnv(projectId: string, name: string, envVarName: string) {
  return { projectId, hostId: 'local', name, value: { kind: 'host-env', envVarName }, updatedAt: 1 }
}

type SavedBinding = { projectId: string; name: string; value: { envVarName?: string } }

describe('HostProjectSecretBindingStore file integrity', () => {
  let dir: string
  let filePath: string
  const next = { projectId: 'third', name: 'C', kind: 'host-env', envVarName: 'C' } as const
  const file = {
    version: 1,
    bindings: [
      hostEnv('first', 'A', 'ORCA_TEST_SOURCE'),
      {
        projectId: 'second',
        hostId: 'local',
        name: 'B',
        updatedAt: 1,
        value: { kind: 'host-vault', sealedRef: 'sb_old', hint: 'old hint' }
      }
    ],
    sealedBlobs: { sb_old: 'c2VhbGVk' }
  }

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'orca-secret-bindings-'))
    filePath = path.join(dir, 'project-secret-bindings.json')
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    await fs.rm(dir, { recursive: true, force: true })
  })

  const aws = {
    projectId: 'first',
    name: 'A',
    kind: 'aws-secrets-manager',
    secretId: 'app'
  } as const
  const op = {
    projectId: 'first',
    name: 'A',
    kind: 'onepassword',
    reference: 'op://a/b/c'
  } as const
  const connectors = {
    awsSecretsManager: { enabled: true, localProfile: 'global', region: 'us-east-1' },
    onepassword: { enabled: true, account: 'global' }
  }

  it('preserves binding overrides on legacy edits without pinning connector defaults', async () => {
    const store = new HostProjectSecretBindingStore(filePath)
    await store.setBinding({ ...aws, region: 'us-west-2', profile: 'specific' })
    await store.setBinding(ProjectSecretBindingSet.parse({ ...aws, profile: 'global' }), connectors)
    const saved = JSON.parse(await fs.readFile(filePath, 'utf8'))
    expect(saved.bindings[0].value).toMatchObject({ region: 'us-west-2', profile: 'specific' })
    await store.setBinding(ProjectSecretBindingSet.parse({ ...aws, profile: '' }), connectors)
    expect(JSON.parse(await fs.readFile(filePath, 'utf8')).bindings[0].value).toEqual({
      kind: 'aws-secrets-manager',
      secretId: 'app',
      region: 'us-west-2'
    })
    await store.setBinding({ ...op, account: 'specific' })
    await store.setBinding({ ...op, account: 'global' }, connectors)
    expect(await store.listSummaries('first')).toMatchObject([{ account: 'specific' }])
    await store.setBinding(ProjectSecretBindingSet.parse(op), connectors)
    expect(await store.listSummaries('first')).toMatchObject([{ account: 'specific' }])
    await store.setBinding(ProjectSecretBindingSet.parse({ ...op, account: '' }), connectors)
    expect(await store.listSummaries('first')).toMatchObject([{ account: null }])
    await store.setBinding(aws, connectors)
    await store.setBinding({ ...aws, profile: 'global' }, connectors)
    expect(JSON.parse(await fs.readFile(filePath, 'utf8')).bindings[0].value).toEqual({
      kind: 'aws-secrets-manager',
      secretId: 'app'
    })
  })

  it('round-trips explicit region, omission and reset through the RPC schema and local store', async () => {
    const store = new HostProjectSecretBindingStore(filePath)
    const write = (region?: string) =>
      store.setBinding(ProjectSecretBindingSet.parse({ ...aws, region }), connectors)
    expect(await write(' eu-west-1 ')).toMatchObject({ region: 'eu-west-1' })
    await store.setBinding(aws)
    expect(await store.listSummaries('first')).toMatchObject([{ region: 'eu-west-1' }])
    expect(await write('')).toMatchObject({ region: null })
    await store.setBinding({ ...aws, region: 'us-west-1' })
    await store.setBinding({ ...aws, region: '' })
    expect(await store.listSummaries('first')).toMatchObject([{ region: null }])
  })

  it.each(['EIO', 'ENOENT'])(
    'keeps both projects on %s with an existing file and retries safely',
    async (code) => {
      const store = new HostProjectSecretBindingStore(filePath)
      const original = JSON.stringify(file)
      await fs.writeFile(filePath, original)
      vi.spyOn(fs, 'readFile').mockRejectedValueOnce(Object.assign(new Error('c2VhbGVk'), { code }))
      await expect(store.setBinding(next)).rejects.toThrow(/^Cannot read project secret bindings$/)
      const actual = await fs.readFile(filePath)
      const expected = Buffer.from(original)
      expect(actual.length).toBe(expected.length)
      expect(actual.equals(expected)).toBe(true)
      await store.setBinding(next)
      const saved = JSON.parse(await fs.readFile(filePath, 'utf8'))
      expect(saved.bindings.map((entry: SavedBinding) => entry.projectId)).toEqual([
        'first',
        'second',
        'third'
      ])
      expect(saved.bindings[1].value).toEqual({ kind: 'host-vault', sealedRef: 'sb_old' })
      expect(saved.sealedBlobs).toEqual(file.sealedBlobs)
    }
  )

  it.each([
    JSON.stringify(file).slice(0, -1),
    JSON.stringify({ ...file, bindings: {} }),
    JSON.stringify({ ...file, sealedBlobs: [] }),
    JSON.stringify({ ...file, sealedBlobs: { sb_old: 7 } }),
    JSON.stringify({ ...file, sealedBlobs: {} }),
    JSON.stringify({ ...file, version: 2 }),
    JSON.stringify({ ...file, bindings: [...file.bindings, { value: { kind: 'host-env' } }] })
  ])('refuses to rewrite or delete from damaged data %#', async (raw) => {
    const store = new HostProjectSecretBindingStore(filePath)
    await fs.writeFile(filePath, raw)
    await expect(store.deleteBinding('first', 'A')).rejects.toThrow(
      /^Invalid project secret bindings$/
    )
    await expect(store.setBinding(next)).rejects.toThrow(/^Invalid project secret bindings$/)
    const actual = await fs.readFile(filePath)
    const expected = Buffer.from(raw)
    expect(actual.length).toBe(expected.length)
    expect(actual.equals(expected)).toBe(true)
  })

  it('allows first creation and resolves a healthy project despite unrelated damage', async () => {
    const store = new HostProjectSecretBindingStore(filePath)
    await store.setBinding(next)
    expect(await store.listSummaries('third')).toMatchObject([{ name: 'C' }])
    vi.stubEnv('ORCA_TEST_SOURCE', 'synthetic')
    const args = { projectId: 'first', declarations: [{ name: 'A', required: true }] }
    await fs.writeFile(filePath, JSON.stringify({ ...file, bindings: [...file.bindings, null] }))
    expect((await store.resolveEnv(args)).resolvedEnv).toEqual({ A: 'synthetic' })
    await fs.writeFile(filePath, '{')
    expect(await store.resolveEnv(args)).toMatchObject({ ready: false, resolvedEnv: {} })
  })
})

describe('HostProjectSecretBindingStore Bitbucket SSH re-key', () => {
  let dir: string
  let filePath: string

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'orca-secret-bindings-'))
    filePath = path.join(dir, 'project-secret-bindings.json')
    const bindings = [
      hostEnv(SSH_ID, 'ONLY_SSH', 'FROM_SSH'),
      {
        projectId: SSH_ID,
        hostId: 'local',
        name: 'BOTH',
        value: { kind: 'host-vault', sealedRef: 'sb_old' },
        updatedAt: 1
      },
      hostEnv(ID, 'BOTH', 'KEPT')
    ]
    const sealedBlobs = { sb_old: 'c2VhbGVk' }
    await fs.writeFile(filePath, JSON.stringify({ version: 1, bindings, sealedBlobs }))
  })

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true })
  })

  async function savedFile() {
    const saved = JSON.parse(await fs.readFile(filePath, 'utf8'))
    return {
      rows: saved.bindings.map((entry: SavedBinding) => [
        entry.projectId,
        entry.name,
        entry.value.envVarName
      ]),
      sealedBlobs: saved.sealedBlobs
    }
  }

  it('moves ssh.bitbucket.org bindings to bitbucket.org without overwriting one', async () => {
    const store = new HostProjectSecretBindingStore(filePath)

    const summaries = await store.listSummaries(ID)
    expect(summaries.map((entry) => [entry.name, entry.referenceDisplay])).toEqual([
      ['ONLY_SSH', '$FROM_SSH'],
      ['BOTH', '$KEPT']
    ])

    await store.setBinding({ projectId: ID, name: 'NEW', kind: 'host-env', envVarName: 'NEW' })
    expect((await savedFile()).rows).toEqual([
      [ID, 'ONLY_SSH', 'FROM_SSH'],
      [SSH_ID, 'BOTH', undefined],
      [ID, 'BOTH', 'KEPT'],
      [ID, 'NEW', 'NEW']
    ])
  })

  it('deletes the ssh.bitbucket.org binding a deleted one shadowed, so it cannot come back', async () => {
    const store = new HostProjectSecretBindingStore(filePath)

    expect(await store.deleteBinding(ID, 'BOTH')).toBe(true)

    expect(await savedFile()).toEqual({ rows: [[ID, 'ONLY_SSH', 'FROM_SSH']], sealedBlobs: {} })
    expect((await store.listSummaries(ID)).map((entry) => entry.name)).toEqual(['ONLY_SSH'])
  })
})
