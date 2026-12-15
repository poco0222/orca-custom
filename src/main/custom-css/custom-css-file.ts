import { constants } from 'node:fs'
import { mkdir, open, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { CUSTOM_CSS_MAX_BYTES, type CustomCssSnapshot } from '../../shared/custom-css'

const CUSTOM_CSS_TEMPLATE = `/*
 * Orca custom stylesheet — loaded after the built-in theme when
 * Settings → Appearance → Custom CSS is on, and reloaded on save.
 *
 * The UI colors come from the variables below. Variable names are internal
 * and may change between releases. url() accepts only inline data: URLs
 * (remote, relative and file:// are dropped), and @import is ignored.
 */

/* Light theme */
:root {
  /* --background: #fff; */
  /* --foreground: #0a0a0a; */
  /* --border: #e5e5e5; */
  /* --accent: #f5f5f5; */
  /* --sidebar: #fafafa; */
  /* --worktree-sidebar: #f5f5f5; */
  /* --worktree-sidebar-border: #e5e5e5; */
}

/* Dark theme */
.dark {
  /* --background: #0a0a0a; */
  /* --foreground: #fafafa; */
  /* --border: rgb(255 255 255 / 0.07); */
  /* --accent: #404040; */
  /* --sidebar: #171717; */
  /* --worktree-sidebar: #2a2a2a; */
  /* --worktree-sidebar-border: rgb(255 255 255 / 0.07); */
}
`

export async function readCustomCssFile(path: string): Promise<CustomCssSnapshot> {
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stat = await file.stat()
      if (!stat.isFile() || stat.nlink > 1) {
        throw new Error('Expected a regular custom.css file')
      }
      if (stat.size > CUSTOM_CSS_MAX_BYTES) {
        return { path, exists: true, css: '', error: { kind: 'too-large', sizeBytes: stat.size } }
      }
      const buffer = Buffer.alloc(CUSTOM_CSS_MAX_BYTES + 1)
      let size = 0
      while (size < buffer.length) {
        const { bytesRead } = await file.read(buffer, size, buffer.length - size, null)
        if (!bytesRead) {
          break
        }
        size += bytesRead
      }
      if (size > CUSTOM_CSS_MAX_BYTES) {
        return { path, exists: true, css: '', error: { kind: 'too-large', sizeBytes: size } }
      }
      return { path, exists: true, css: buffer.toString('utf8', 0, size), error: null }
    } finally {
      await file.close()
    }
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return { path, exists: false, css: '', error: null }
    }
    return {
      path,
      exists: true,
      css: '',
      error: { kind: 'unreadable', message: error instanceof Error ? error.message : String(error) }
    }
  }
}

export async function ensureCustomCssFile(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  try {
    await writeFile(path, CUSTOM_CSS_TEMPLATE, { encoding: 'utf8', flag: 'wx', mode: 0o600 })
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
      throw error
    }
  }
}
