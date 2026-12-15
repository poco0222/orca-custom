import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CUSTOM_CSS_MAX_BYTES } from '../../shared/custom-css'
import { ensureCustomCssFile, readCustomCssFile } from './custom-css-file'

describe('custom-css-file', () => {
  let home: string
  let path: string

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'orca-custom-css-'))
    path = join(home, 'custom.css')
  })

  afterEach(() => {
    rmSync(home, { recursive: true, force: true })
  })

  it('reports a missing file without an error', async () => {
    expect(await readCustomCssFile(path)).toEqual({ path, exists: false, css: '', error: null })
  })

  it('creates the folder and a commented template that changes nothing', async () => {
    await ensureCustomCssFile(path)
    const css = readFileSync(path, 'utf8')
    expect(css).toContain('--background')
    // Every declaration in the template is commented out.
    expect(css.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/--[a-z-]+\s*:/)
  })

  it('never overwrites an existing file', async () => {
    await ensureCustomCssFile(path)
    writeFileSync(path, ':root { --background: #123456; }')
    await ensureCustomCssFile(path)
    expect((await readCustomCssFile(path)).css).toBe(':root { --background: #123456; }')
  })

  it('rejects a link to another profile', async () => {
    const other = join(home, 'other.css')
    writeFileSync(other, 'private')
    symlinkSync(other, path)
    await ensureCustomCssFile(path)
    expect((await readCustomCssFile(path)).error?.kind).toBe('unreadable')
    expect(readFileSync(other, 'utf8')).toBe('private')
  })

  it('refuses files over the size limit', async () => {
    await ensureCustomCssFile(path)
    writeFileSync(path, 'a'.repeat(CUSTOM_CSS_MAX_BYTES + 1))
    const snapshot = await readCustomCssFile(path)
    expect(snapshot.css).toBe('')
    expect(snapshot.error).toEqual({ kind: 'too-large', sizeBytes: CUSTOM_CSS_MAX_BYTES + 1 })
  })
})
