import fs from 'node:fs/promises'
import { parseExecutionHostId } from '../../../shared/execution-host/execution-host'
import type { HostProjectSecretBinding } from '../../../shared/project/secrets/project-secret-types'
import { foldBitbucketSshBindings } from './bitbucket-binding-fold'

export type PersistedSecretBindingsFile = {
  version: 1
  bindings: HostProjectSecretBinding[]
  /** Base64-encoded encrypted blobs keyed by `sealedRef`. Never leaves this host. */
  sealedBlobs: Record<string, string>
}

function emptyFile(): PersistedSecretBindingsFile {
  return { version: 1, bindings: [], sealedBlobs: {} }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isBinding(entry: unknown): entry is HostProjectSecretBinding {
  if (
    !isRecord(entry) ||
    !nonEmpty(entry.projectId) ||
    !nonEmpty(entry.name) ||
    !nonEmpty(entry.hostId) ||
    !parseExecutionHostId(entry.hostId) ||
    !Number.isFinite(entry.updatedAt) ||
    !isRecord(entry.value)
  ) {
    return false
  }
  const value = entry.value
  switch (value.kind) {
    case 'host-vault':
      return nonEmpty(value.sealedRef)
    case 'host-env':
      return nonEmpty(value.envVarName)
    case 'aws-secrets-manager':
      return (
        nonEmpty(value.secretId) &&
        [value.jsonKey, value.profile, value.region].every(
          (field) => field === undefined || typeof field === 'string'
        )
      )
    case 'onepassword':
      return (
        nonEmpty(value.reference) &&
        value.reference.startsWith('op://') &&
        (value.account === undefined || typeof value.account === 'string')
      )
    default:
      return false
  }
}

function parseBindings(raw: unknown, resolving: boolean): PersistedSecretBindingsFile {
  if (!isRecord(raw) || raw.version !== 1 || !Array.isArray(raw.bindings)) {
    throw new Error('Invalid project secret bindings')
  }
  const blobs = isRecord(raw.sealedBlobs) ? raw.sealedBlobs : null
  const entries = Object.entries(blobs ?? {}).filter(
    (item): item is [string, string] => nonEmpty(item[0]) && nonEmpty(item[1])
  )
  if (!resolving && (!blobs || entries.length !== Object.keys(blobs).length)) {
    throw new Error('Invalid project secret bindings')
  }
  const sealedBlobs = Object.fromEntries(entries)
  const bindings: HostProjectSecretBinding[] = []
  const refs = new Set<string>()
  for (const entry of raw.bindings) {
    if (!isBinding(entry)) {
      if (resolving) {
        continue
      }
      throw new Error('Invalid project secret bindings')
    }
    if (entry.value.kind === 'host-vault') {
      const { sealedRef } = entry.value
      if (!resolving && (!Object.hasOwn(sealedBlobs, sealedRef) || refs.has(sealedRef))) {
        throw new Error('Invalid project secret bindings')
      }
      refs.add(sealedRef)
      // Drop legacy plaintext hints.
      bindings.push({ ...entry, value: { kind: 'host-vault', sealedRef } })
    } else {
      bindings.push(entry)
    }
  }
  return { version: 1, bindings: foldBitbucketSshBindings(bindings), sealedBlobs }
}

export async function readBindingFile(
  filePath: string,
  mode: 'strict' | 'resolve' = 'strict'
): Promise<PersistedSecretBindingsFile> {
  let raw: Buffer
  try {
    raw = await fs.readFile(filePath)
  } catch (error) {
    if (mode === 'resolve') {
      return emptyFile()
    }
    if (isRecord(error) && error.code === 'ENOENT') {
      // A dangling symlink also returns ENOENT. Never replace it with a new store.
      try {
        await fs.lstat(filePath)
      } catch (statError) {
        if (isRecord(statError) && statError.code === 'ENOENT') {
          return emptyFile()
        }
      }
    }
    throw new Error('Cannot read project secret bindings')
  }
  try {
    return parseBindings(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)),
      mode === 'resolve'
    )
  } catch {
    if (mode === 'resolve') {
      return emptyFile()
    }
    // Parser errors can include secret material.
    throw new Error('Invalid project secret bindings')
  }
}
