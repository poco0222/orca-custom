import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { onTestFinished, expect, it } from 'vitest'
import { localDiskSftp } from '../agent-hooks/installation/remote/local-disk-sftp.test-fixture'
import { dshHookService } from '../dsh/hook-service'
import { jcodeHookService } from '../jcode/hook-service'
import { devinHookService } from './hook-service'

it.each([
  {
    service: devinHookService,
    file: '.config/devin/config.json',
    initial: '{}',
    save: '{"user":true}',
    hook: 'devin-hook.sh'
  },
  {
    service: dshHookService,
    file: '.dsh/cordis.patch.yml',
    initial: '',
    save: '- insert: []\n',
    hook: 'orca-agent-hooks'
  },
  {
    service: jcodeHookService,
    file: '.jcode/config.toml',
    initial: null,
    save: '[hooks]\nturn_end = "my-gate"\n',
    hook: 'jcode-hook.sh'
  }
])('merges a save during upload of $file', async ({ service, file, initial, save, hook }) => {
  const home = mkdtempSync(join(tmpdir(), 'orca-hook-save-')).replaceAll('\\', '/')
  onTestFinished(() => rmSync(home, { force: true, recursive: true }))
  const path = `${home}/${file}`
  mkdirSync(dirname(path), { recursive: true })
  if (initial !== null) {
    writeFileSync(path, initial)
  }
  let saved = false
  const result = await service.installRemote(
    localDiskSftp({
      onBeforeWrite(tmp) {
        if (!saved && dirname(tmp) === dirname(path)) {
          saved = true
          writeFileSync(path, save)
        }
      }
    }),
    home
  )
  expect(result.state).toBe(file.includes('jcode') ? 'partial' : 'installed')
  const text = readFileSync(path, 'utf8')
  if (service === devinHookService) {
    expect(JSON.parse(text)).toMatchObject({ user: true })
  } else {
    expect(text).toContain(service === jcodeHookService ? 'turn_end = "my-gate"' : '- insert: []')
  }
  expect(text).toContain(hook)
})

it('refuses a new flow-style patch on retry', async () => {
  const home = mkdtempSync(join(tmpdir(), 'orca-dsh-')).replaceAll('\\', '/')
  onTestFinished(() => rmSync(home, { force: true, recursive: true }))
  const path = `${home}/.dsh/cordis.patch.yml`
  const save = '[{insert: []}]'
  const result = await dshHookService.installRemote(
    localDiskSftp({
      onBeforeWrite(tmp) {
        if (dirname(tmp) === dirname(path)) {
          writeFileSync(path, save)
        }
      }
    }),
    home
  )
  expect(result.state).toBe('error')
  expect(readFileSync(path, 'utf8')).toBe(save)
})

it('stops after repeated saves without publishing stale hooks', async () => {
  const home = mkdtempSync(join(tmpdir(), 'orca-jcode-')).replaceAll('\\', '/')
  onTestFinished(() => rmSync(home, { force: true, recursive: true }))
  const path = `${home}/.jcode/config.toml`
  let saves = 0
  const result = await jcodeHookService.installRemote(
    localDiskSftp({
      onBeforeWrite(tmp) {
        if (dirname(tmp) === dirname(path) && saves < 5) {
          writeFileSync(path, `revision = ${++saves}`)
        }
      }
    }),
    home
  )
  expect(result.state).toBe('error')
  expect(readFileSync(path, 'utf8')).toBe('revision = 3')
})

it('keeps a DSH patch created at first publication', async () => {
  const home = mkdtempSync(join(tmpdir(), 'orca-dsh-')).replaceAll('\\', '/')
  onTestFinished(() => rmSync(home, { force: true, recursive: true }))
  const path = `${home}/.dsh/cordis.patch.yml`
  let created = false
  const result = await dshHookService.installRemote(
    localDiskSftp({
      onBeforePublish(_, dst) {
        if (dst === path && !created) {
          created = true
          writeFileSync(path, '- insert: []\n')
        }
      }
    }),
    home
  )
  expect(result.state).toBe('installed')
  expect(readFileSync(path, 'utf8')).toContain('- insert: []')
})
