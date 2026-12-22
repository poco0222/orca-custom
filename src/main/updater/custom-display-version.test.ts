import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { candidateDisplayVersion, readCustomDisplayVersion } from './custom-display-version'

let root = ''
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'custom-display-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function pack(id: string, serial: unknown, label?: string): string {
  const resources = join(root, id, 'Orca Custom.app/Contents/Resources')
  mkdirSync(join(resources, 'orca-custom'), { recursive: true })
  writeFileSync(
    join(resources, 'orca-custom/release.json'),
    JSON.stringify({ version: '1.4.311', serial })
  )
  if (label !== undefined) {
    writeFileSync(join(resources, 'orca-custom/display-version.json'), label)
  }
  return resources
}

it('labels a package without hiding its revision or official base', async () => {
  const resources = pack('1.4.311-r37', 37, '{"version":"1.4.318 RC1"}')
  expect(await readCustomDisplayVersion(resources)).toEqual({
    display: '1.4.318 RC1 (r37)',
    base: '1.4.311'
  })
  expect(await candidateDisplayVersion(root, '1.4.311-r37')).toBe('1.4.318 RC1 (r37)')
})

it.each([undefined, '{broken', '{"version":"official 1.4.318"}', '{"version":318}'])(
  'falls back to the release id for a package labelled %s',
  async (label) => {
    pack('1.4.311-r36', 36, label)
    expect(await candidateDisplayVersion(root, '1.4.311-r36')).toBe('1.4.311-r36')
  }
)

it('never describes a target with another package or path', async () => {
  pack('1.4.311-r38', 37, '{"version":"1.4.318 RC1"}')
  expect(await candidateDisplayVersion(root, '1.4.311-r38')).toBeUndefined()
  expect(await candidateDisplayVersion(root, '1.4.311-r39')).toBeUndefined()
  expect(await candidateDisplayVersion(join(root, 'x'), '../1.4.311-r38')).toBeUndefined()
  expect(await candidateDisplayVersion(root, undefined)).toBeUndefined()
  expect(await readCustomDisplayVersion(pack('bad', '37'))).toBeNull()
})
