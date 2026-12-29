import {
  utimes,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  symlink,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SkillDeleteRequest } from '../../../shared/skills/deletion/skill-delete-contract'
import { deleteSkills } from './skill-deletion'

import {
  nativeSkillInstallFilesystem,
  type SkillInstallFilesystem
} from '../filesystem/skill-install-filesystem'
import {
  readSkillInstallReceipt,
  writeSkillInstallReceipt
} from '../transaction-state/skill-install-provenance'
import {
  skillDeleteJournalPath,
  writeSkillDeleteJournal,
  recoverSkillDeleteTransaction
} from './skill-delete-recovery'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
  vi.restoreAllMocks()
})

async function fixture(): Promise<{
  home: string
  stateDirectory: string
  canonicalDirectory: string
  file: string
}> {
  const home = await mkdtemp(join(tmpdir(), 'orca-skill-delete-service-'))
  roots.push(home)
  const canonicalDirectory = join(home, '.agents', 'skills', 'demo')
  await mkdir(canonicalDirectory, { recursive: true })
  const file = join(canonicalDirectory, 'SKILL.md')
  await writeFile(file, '---\nname: demo\ndescription: Demo\n---\n\n# Demo\n')
  return { home, stateDirectory: join(home, 'state'), canonicalDirectory, file }
}

async function request(file: string): Promise<SkillDeleteRequest> {
  return {
    operationId: 'op',
    skills: [
      {
        id: 'skill-id',
        directoryPath: join(file, '..'),
        skillFilePath: file,
        name: 'demo',
        updatedAt: (await stat(file)).mtimeMs
      }
    ]
  }
}

function run(
  home: string,
  stateDirectory: string,
  deleteRequest: SkillDeleteRequest,
  filesystem: SkillInstallFilesystem = nativeSkillInstallFilesystem
) {
  return deleteSkills({
    request: deleteRequest,
    target: { kind: 'native-host', cwd: undefined },
    repos: [],
    filesystem,
    stateDirectory,
    homeDir: home,
    lockTimeoutMs: 50
  })
}

async function exists(path: string): Promise<boolean> {
  return Boolean(await lstat(path).catch(() => null))
}

describe('deleteSkills', () => {
  it('removes the canonical skill and its directory alias', async () => {
    const { home, stateDirectory, canonicalDirectory, file } = await fixture()
    const directoryAlias = join(home, '.claude', 'skills', 'demo')
    await mkdir(join(home, '.claude', 'skills'), { recursive: true })
    // Product aliases are junctions on Windows (skill-native-alias.ts); POSIX ignores the type.
    await symlink(canonicalDirectory, directoryAlias, 'junction')

    const result = await run(home, stateDirectory, await request(file))
    expect(result.skills[0].status).toBe('deleted')
    expect(await exists(canonicalDirectory)).toBe(false)
    expect(await exists(directoryAlias)).toBe(false)
    expect(await readdir(join(home, '.agents', 'skills'))).toEqual([])
    expect(await exists(skillDeleteJournalPath(stateDirectory, canonicalDirectory))).toBe(false)
  })

  // File links need the Windows symlink privilege, which stock hosts lack.
  it.skipIf(process.platform === 'win32')(
    'removes a file alias inside another agent folder',
    async () => {
      const { home, stateDirectory, file } = await fixture()
      const fileAliasDirectory = join(home, '.codex', 'skills', 'demo')
      const fileAlias = join(fileAliasDirectory, 'SKILL.md')
      const notes = join(fileAliasDirectory, 'notes.md')
      await mkdir(fileAliasDirectory, { recursive: true })
      await symlink(file, fileAlias)
      await writeFile(notes, 'kept')

      const result = await run(home, stateDirectory, await request(file))
      expect(result.skills[0].status).toBe('deleted')
      expect(await exists(fileAlias)).toBe(false)
      expect(await readFile(notes, 'utf8')).toBe('kept')
    }
  )

  it('restores every staged placement when a later rename fails', async () => {
    const { home, stateDirectory, canonicalDirectory, file } = await fixture()
    const aliasDirectory = join(home, '.claude', 'skills', 'demo')
    await mkdir(join(home, '.claude', 'skills'), { recursive: true })
    await symlink(canonicalDirectory, aliasDirectory, 'junction')

    let renames = 0
    const filesystem: SkillInstallFilesystem = {
      ...nativeSkillInstallFilesystem,
      rename: async (source, target) => {
        renames += 1
        if (renames === 2) {
          throw new Error('EBUSY')
        }
        return nativeSkillInstallFilesystem.rename(source, target)
      }
    }

    const result = await run(home, stateDirectory, await request(file), filesystem)
    expect(result.skills[0].status).toBe('failed')
    expect(await exists(canonicalDirectory)).toBe(true)
    expect(await exists(aliasDirectory)).toBe(true)
  })

  it('reports partial with the staged paths when the rollback itself fails', async () => {
    const { home, stateDirectory, canonicalDirectory, file } = await fixture()
    await mkdir(join(home, '.claude', 'skills'), { recursive: true })
    await symlink(canonicalDirectory, join(home, '.claude', 'skills', 'demo'), 'junction')

    let renames = 0
    const filesystem: SkillInstallFilesystem = {
      ...nativeSkillInstallFilesystem,
      rename: async (source, target) => {
        renames += 1
        if (renames === 1) {
          return nativeSkillInstallFilesystem.rename(source, target)
        }
        throw new Error('EACCES')
      }
    }

    const result = await run(home, stateDirectory, await request(file), filesystem)
    // Partial means neither restored nor removed; failed would falsely imply no change.
    expect(result.skills[0].status).toBe('partial')
    expect(result.skills[0].stagedPaths?.length).toBe(1)
  })

  it('reports partial rather than deleted when a staged removal fails', async () => {
    const { home, stateDirectory, file } = await fixture()
    const filesystem: SkillInstallFilesystem = {
      ...nativeSkillInstallFilesystem,
      remove: async () => {
        throw new Error('EACCES')
      }
    }
    const result = await run(home, stateDirectory, await request(file), filesystem)
    expect(result.skills[0].status).toBe('partial')
    expect(result.skills[0].stagedPaths?.length).toBe(1)
  })

  it('deletes the install receipt so no phantom managed install survives', async () => {
    const { home, stateDirectory, canonicalDirectory, file } = await fixture()
    await writeSkillInstallReceipt(stateDirectory, {
      schemaVersion: 1,
      packageId: 'package_1',
      versionId: 'version_1',
      packageDigest: 'a'.repeat(64),
      archiveSha256: 'b'.repeat(64),
      scope: 'global',
      destinationIdentity: 'identity',
      canonicalPath: canonicalDirectory,
      placements: [],
      installedAt: new Date(0).toISOString(),
      hostIdentity: 'host'
    })
    await run(home, stateDirectory, await request(file))
    expect(await readSkillInstallReceipt(stateDirectory, canonicalDirectory)).toBeNull()
  })

  it('removes a link to outside content and leaves the content itself intact', async () => {
    const { home, stateDirectory } = await fixture()
    const managedElsewhere = join(home, '.local', 'share', 'devex', 'skills', 'linked')
    await mkdir(managedElsewhere, { recursive: true })
    await writeFile(
      join(managedElsewhere, 'SKILL.md'),
      '---\nname: linked\ndescription: Linked\n---\n'
    )
    const link = join(home, '.claude', 'skills', 'linked')
    await mkdir(join(home, '.claude', 'skills'), { recursive: true })
    await symlink(managedElsewhere, link, 'junction')

    const result = await run(home, stateDirectory, await request(join(link, 'SKILL.md')))
    expect(result.skills[0].status).toBe('deleted')
    expect(await exists(link)).toBe(false)
    expect(await exists(join(managedElsewhere, 'SKILL.md'))).toBe(true)
  })

  it('blocks a home alias of a user-scoped Claude plugin skill without a workspace', async () => {
    const { home, stateDirectory } = await fixture()
    const installPath = join(home, '.claude', 'plugins', 'cache', 'pstack', '1.0.0')
    const pluginSkill = join(installPath, 'skills', 'poteto')
    await mkdir(pluginSkill, { recursive: true })
    await writeFile(join(pluginSkill, 'SKILL.md'), '---\nname: poteto\ndescription: P\n---\n')
    await writeFile(
      join(home, '.claude', 'settings.json'),
      JSON.stringify({ enabledPlugins: { 'pstack@market': true } })
    )
    await writeFile(
      join(home, '.claude', 'plugins', 'installed_plugins.json'),
      JSON.stringify({ plugins: { 'pstack@market': [{ scope: 'user', installPath }] } })
    )
    const link = join(home, '.claude', 'skills', 'poteto')
    await mkdir(join(home, '.claude', 'skills'), { recursive: true })
    await symlink(pluginSkill, link, 'junction')

    const result = await run(home, stateDirectory, await request(join(link, 'SKILL.md')))
    expect(result.skills[0]).toMatchObject({ status: 'skipped', blocked: 'plugin' })
    expect(await exists(link)).toBe(true)
  })

  it('skips a blocked skill without touching disk', async () => {
    const { home, stateDirectory, file } = await fixture()
    const deleteRequest = await request(file)
    const result = await run(home, stateDirectory, {
      ...deleteRequest,
      skills: [{ ...deleteRequest.skills[0], updatedAt: 1 }]
    })
    expect(result.skills[0]).toMatchObject({ status: 'skipped', blocked: 'stale' })
    expect(await exists(file)).toBe(true)
  })
})

it.skipIf(process.platform === 'win32')(
  'preserves a concurrent write during alias directory cleanup',
  async () => {
    const { home, stateDirectory, file } = await fixture()
    const directory = join(home, '.codex', 'skills', 'demo')
    await mkdir(directory, { recursive: true })
    await symlink(file, join(directory, 'SKILL.md'))
    const notes = join(directory, 'notes')
    const filesystem = {
      ...nativeSkillInstallFilesystem,
      async remove(path: string) {
        if (path === directory) {
          await writeFile(notes, 'keep')
        }
        await nativeSkillInstallFilesystem.remove(path)
      },
      async removeEmptyDirectory(path: string) {
        await writeFile(notes, 'keep')
        await nativeSkillInstallFilesystem.removeEmptyDirectory!(path)
      }
    }
    expect(
      (await run(home, stateDirectory, await request(file), filesystem)).skills[0].status
    ).toBe('deleted')
    expect(await readFile(notes, 'utf8')).toBe('keep')
  }
)

it.each(['file', 'subsecond change', 'alias'])(
  'rechecks the %s after enumeration before staging',
  async (change) => {
    const { home, stateDirectory, file, canonicalDirectory } = await fixture()
    let changed = false
    const result = await run(home, stateDirectory, await request(file), {
      ...nativeSkillInstallFilesystem,
      async inspectPaths(paths) {
        const values = await nativeSkillInstallFilesystem.inspectPaths!(paths)
        if (!changed && paths.includes(canonicalDirectory) && paths.includes(file)) {
          changed = true
          if (change === 'file') {
            await utimes(file, 1, 1)
          } else if (change === 'subsecond change') {
            await utimes(file, 1, ((await stat(file)).mtimeMs + 500) / 1000)
          } else {
            await mkdir(join(home, '.claude', 'skills'), { recursive: true })
            await symlink(canonicalDirectory, join(home, '.claude', 'skills', 'demo'), 'junction')
          }
        }
        return values
      }
    })
    expect(changed).toBe(true)
    expect(result.skills[0]).toMatchObject({ status: 'skipped', blocked: 'stale' })
    expect(await exists(file)).toBe(true)
  }
)

it('keeps the old journal and both copies until the conflict is resolved', async () => {
  const { home, stateDirectory, file, canonicalDirectory } = await fixture()
  const stagedPath = join(canonicalDirectory, '..', '.demo.orca-skill-delete-old')
  await mkdir(stagedPath)
  await writeFile(join(stagedPath, 'SKILL.md'), 'parked')
  await writeSkillDeleteJournal(stateDirectory, {
    schemaVersion: 1,
    operation: 'delete',
    phase: 'staging',
    canonicalPath: canonicalDirectory,
    wslDistro: null,
    allowedRoots: [join(canonicalDirectory, '..')],
    movedCount: 1,
    moves: [{ sourcePath: canonicalDirectory, stagedPath, kind: 'canonical' }]
  })
  const journal = skillDeleteJournalPath(stateDirectory, canonicalDirectory)
  const before = await readFile(journal, 'utf8')
  expect((await run(home, stateDirectory, await request(file))).skills[0].status).toBe('failed')
  expect(await readFile(journal, 'utf8')).toBe(before)
  expect(await exists(file)).toBe(true)
  await rm(canonicalDirectory, { recursive: true })
  await recoverSkillDeleteTransaction(stateDirectory, canonicalDirectory)
  expect(await readFile(file, 'utf8')).toBe('parked')
  expect(await exists(journal)).toBe(false)
})

it('retains the intent when a rename succeeded but the guest disconnected before acknowledging it', async () => {
  const { home, stateDirectory, file, canonicalDirectory } = await fixture()
  let disconnected = false
  const result = await run(home, stateDirectory, await request(file), {
    ...nativeSkillInstallFilesystem,
    async rename(source, target) {
      if (!disconnected) {
        await nativeSkillInstallFilesystem.rename(source, target)
      }
      disconnected = true
      throw new Error('disconnected')
    },
    async inspectPaths(paths) {
      if (disconnected) {
        throw new Error('disconnected')
      }
      return nativeSkillInstallFilesystem.inspectPaths!(paths)
    }
  })
  expect(result.skills[0].status).toBe('partial')
  expect(await exists(skillDeleteJournalPath(stateDirectory, canonicalDirectory))).toBe(true)
  await recoverSkillDeleteTransaction(stateDirectory, canonicalDirectory)
  expect(await exists(file)).toBe(true)
})

it('preserves a newly installed receipt and staged data during committed delete recovery', async () => {
  const { stateDirectory, canonicalDirectory, file } = await fixture()
  const stagedPath = join(canonicalDirectory, '..', '.demo.orca-skill-delete-old')
  await nativeSkillInstallFilesystem.rename(canonicalDirectory, stagedPath)
  await writeSkillDeleteJournal(stateDirectory, {
    schemaVersion: 1,
    operation: 'delete',
    phase: 'staged',
    canonicalPath: canonicalDirectory,
    wslDistro: null,
    allowedRoots: [join(canonicalDirectory, '..')],
    movedCount: 1,
    moves: [{ sourcePath: canonicalDirectory, stagedPath, kind: 'canonical' }]
  })
  await writeSkillInstallReceipt(stateDirectory, {
    schemaVersion: 1,
    canonicalPath: canonicalDirectory,
    packageId: 'demo',
    versionId: 'new',
    packageDigest: 'a'.repeat(64),
    scope: 'global',
    destinationIdentity: 'global',
    hostIdentity: 'host',
    archiveSha256: 'b'.repeat(64),
    installedAt: 'new',
    placements: []
  })
  await expect(recoverSkillDeleteTransaction(stateDirectory, canonicalDirectory)).rejects.toThrow(
    'skill-delete-recovery-conflict'
  )
  expect((await readSkillInstallReceipt(stateDirectory, canonicalDirectory))?.versionId).toBe('new')
  expect(await exists(join(stagedPath, 'SKILL.md'))).toBe(true)
  expect(await exists(file)).toBe(false)
})
