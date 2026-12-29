import {
  skillDeleteJournalPath,
  writeSkillDeleteJournal
} from '../skill-delete/skill-delete-recovery'
import { recoverSkillRemovalTransaction, skillRemovalJournalPath } from './skill-remove-recovery'
import {
  skillInstallReceiptPath,
  writeSkillStateFile,
  type SkillInstallReceiptV1
} from '../transaction-state/skill-install-provenance'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { nativeSkillInstallFilesystem } from '../filesystem/skill-install-filesystem'
import { installSharedSkill } from '../install/skill-installation'
import { createSkillPackageArchive } from '../package-archive/skill-package-creation'
import { recoverPendingSkillTransactions } from '../transaction-state/skill-transaction-startup-recovery'
import { removeLocalSharedSkill } from './skill-remove-transaction'

it('reinstalls a managed skill after cleanup stopped between backup deletions', async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'orca-skill-removal-')))
  onTestFinished(() => rm(home, { recursive: true, force: true }))
  const source = join(home, 'source')
  const archivePath = join(home, 'demo.tar.gz')
  const content = '---\nname: demo\ndescription: Demo\n---\n\n# Demo\n'
  await mkdir(source)
  await writeFile(join(source, 'SKILL.md'), content)
  await createSkillPackageArchive({
    sourceDirectory: source,
    archivePath,
    packageId: 'package_1',
    versionId: 'version_1'
  })
  const providerRoot = join(home, '.claude', 'skills')
  const canonicalRoot = join(home, '.agents', 'skills')
  const stateDirectory = join(home, 'skill-installs')
  const install = {
    operationId: 'install',
    archivePath,
    homeDirectory: home,
    orcaStateDirectory: home,
    scope: 'global' as const,
    destinationIdentity: 'global:test',
    hostIdentity: 'test',
    detectedProviders: ['claude'],
    providerRootOverrides: { claude: providerRoot }
  }
  expect((await installSharedSkill(install)).status).toBe('installed')
  await expect(
    removeLocalSharedSkill({
      operationId: 'remove',
      stateDirectory,
      canonicalPath: join(canonicalRoot, 'demo'),
      allowedProviderRoots: [providerRoot],
      filesystem: {
        ...nativeSkillInstallFilesystem,
        async remove(path) {
          if (dirname(path) === canonicalRoot) {
            throw new Error('cleanup interrupted')
          }
          await nativeSkillInstallFilesystem.remove(path)
        }
      }
    })
  ).rejects.toThrow('cleanup interrupted')

  const [backup] = await readdir(canonicalRoot)
  const edit = join(canonicalRoot, backup, 'local.md')
  await writeFile(edit, 'keep')
  expect((await recoverPendingSkillTransactions(stateDirectory)).failures).toHaveLength(1)
  expect(await readFile(edit, 'utf8')).toBe('keep')
  await rm(edit)
  expect((await recoverPendingSkillTransactions(stateDirectory)).failures).toEqual([])
  expect(await readdir(canonicalRoot)).toEqual([])
  expect((await installSharedSkill({ ...install, operationId: 'retry' })).status).toBe('installed')
  expect(await readFile(join(providerRoot, 'demo', 'SKILL.md'), 'utf8')).toBe(content)
})

async function interruptedRemoval(
  phase: 'prepared' | 'moving' | 'receipt-removed' = 'moving',
  wslDistro?: string
) {
  const state = await mkdtemp(join(tmpdir(), 'orca-skill-removal-'))
  onTestFinished(() => rm(state, { recursive: true, force: true }))
  const canonicalPath = join(state, 'demo')
  const backupPath = join(state, '.demo.orca-remove-backup-old')
  await mkdir(backupPath)
  await writeFile(join(backupPath, 'SKILL.md'), 'original')
  const { observedDigest } = await nativeSkillInstallFilesystem.observeSkill(backupPath)
  const receipt: SkillInstallReceiptV1 = {
    schemaVersion: 1,
    canonicalPath,
    packageId: 'demo',
    versionId: '1',
    packageDigest: observedDigest,
    scope: 'global',
    destinationIdentity: 'global',
    hostIdentity: 'host',
    archiveSha256: 'a'.repeat(64),
    installedAt: 'old',
    ...(wslDistro ? { wslDistro } : {}),
    placements: []
  }
  const journal = skillRemovalJournalPath(state, canonicalPath)
  await writeSkillStateFile(journal, {
    schemaVersion: 1,
    operation: 'remove',
    phase,
    canonicalPath,
    movedCount: phase === 'prepared' ? 0 : 1,
    allowedProviderRoots: [],
    moves: [
      {
        sourcePath: canonicalPath,
        backupPath,
        expectedDigest: observedDigest,
        placement: { path: canonicalPath, topology: 'canonical-copy' }
      }
    ],
    receipt
  })
  return { state, canonicalPath, backupPath, journal, receipt }
}

it.each(['both', 'neither', 'changed receipt', 'invalid receipt', 'changed source'])(
  'protects interrupted removal with %s',
  async (scenario) => {
    const { state, canonicalPath, backupPath, journal, receipt } = await interruptedRemoval()
    const receiptPath = skillInstallReceiptPath(state, canonicalPath)
    if (scenario === 'both' || scenario === 'changed source') {
      await mkdir(canonicalPath)
      await writeFile(join(canonicalPath, 'SKILL.md'), 'new')
    }
    if (scenario === 'neither' || scenario === 'changed source') {
      await rm(backupPath, { recursive: true })
    }
    if (scenario === 'changed receipt') {
      await writeSkillStateFile(receiptPath, { ...receipt, versionId: '2' })
    }
    if (scenario === 'invalid receipt') {
      await writeSkillStateFile(receiptPath, {})
    }
    const before = await readFile(receiptPath, 'utf8').catch(() => null)
    await expect(recoverSkillRemovalTransaction(state, canonicalPath)).rejects.toThrow()
    expect(await readFile(receiptPath, 'utf8').catch(() => null)).toEqual(before)
    expect(await readFile(journal, 'utf8')).toContain(basename(backupPath))
    if (scenario === 'both') {
      expect(await readFile(join(canonicalPath, 'SKILL.md'), 'utf8')).toBe('new')
      await rm(canonicalPath, { recursive: true })
      await recoverSkillRemovalTransaction(state, canonicalPath)
      expect(await readFile(join(canonicalPath, 'SKILL.md'), 'utf8')).toBe('original')
    }
  }
)

it.each(['prepared', 'moving'] as const)(
  'accepts a verified original before rename in %s',
  async (phase) => {
    const { state, canonicalPath, backupPath, journal, receipt } = await interruptedRemoval(phase)
    await nativeSkillInstallFilesystem.rename(backupPath, canonicalPath)
    await writeSkillStateFile(skillInstallReceiptPath(state, canonicalPath), receipt)
    await recoverSkillRemovalTransaction(state, canonicalPath)
    expect(await readFile(join(canonicalPath, 'SKILL.md'), 'utf8')).toBe('original')
    await expect(readFile(journal)).rejects.toMatchObject({ code: 'ENOENT' })
  }
)

it('retains a committed removal until the guest confirms the backup is gone', async () => {
  const { state, canonicalPath, backupPath, journal } = await interruptedRemoval(
    'receipt-removed',
    'guest'
  )
  await rm(backupPath, { recursive: true })
  await expect(
    recoverSkillRemovalTransaction(state, canonicalPath, {
      ...nativeSkillInstallFilesystem,
      async inspectPaths() {
        throw new Error('offline')
      }
    })
  ).rejects.toThrow()
  expect(await readFile(journal, 'utf8')).toContain('receipt-removed')
  await recoverSkillRemovalTransaction(state, canonicalPath, { ...nativeSkillInstallFilesystem })
  await expect(readFile(journal)).rejects.toMatchObject({ code: 'ENOENT' })
  await expect(readFile(skillInstallReceiptPath(state, canonicalPath))).rejects.toMatchObject({
    code: 'ENOENT'
  })
})

it('keeps competing delete and removal journals through startup and retry', async () => {
  const { state, canonicalPath, backupPath, journal } = await interruptedRemoval()
  const deletion = skillDeleteJournalPath(state, canonicalPath)
  await writeSkillDeleteJournal(state, {
    schemaVersion: 1,
    operation: 'delete',
    phase: 'prepared',
    canonicalPath,
    wslDistro: null,
    allowedRoots: [state],
    movedCount: 0,
    moves: []
  })
  const result = await recoverPendingSkillTransactions(state)
  expect(result.failures).toMatchObject([{ code: 'skill-transaction-journal-conflict' }])
  await expect(
    removeLocalSharedSkill({
      canonicalPath,
      stateDirectory: state,
      operationId: 'retry',
      allowedProviderRoots: []
    })
  ).rejects.toThrow('skill-transaction-journal-conflict')
  expect(await readFile(journal, 'utf8')).toContain('moving')
  expect(await readFile(deletion, 'utf8')).toContain('prepared')
  expect(await readFile(join(backupPath, 'SKILL.md'), 'utf8')).toBe('original')
  await rm(deletion)
  expect((await recoverPendingSkillTransactions(state)).failures).toEqual([])
  expect(await readFile(join(canonicalPath, 'SKILL.md'), 'utf8')).toBe('original')
})

it('does not attach a receipt when the restored original changes during rollback', async () => {
  const { state, canonicalPath, journal } = await interruptedRemoval()
  await expect(
    recoverSkillRemovalTransaction(state, canonicalPath, {
      ...nativeSkillInstallFilesystem,
      async rename(source, target) {
        await nativeSkillInstallFilesystem.rename(source, target)
        await writeFile(join(target, 'SKILL.md'), 'replacement')
      }
    })
  ).rejects.toThrow('skill-removal-recovery-conflict')
  expect(await readFile(join(canonicalPath, 'SKILL.md'), 'utf8')).toBe('replacement')
  expect(await readFile(journal, 'utf8')).toContain('moving')
  await expect(readFile(skillInstallReceiptPath(state, canonicalPath))).rejects.toMatchObject({
    code: 'ENOENT'
  })
})
