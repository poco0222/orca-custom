import { copyFile, mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { verifyCustomLauncher } from './custom-helper'
import { resolveMacOSComputerUseExecutablePath } from './macos-native-provider-paths'

vi.mock('../../../shared/custom-build', () => ({ CUSTOM_BUILD: true }))

it.skipIf(process.platform !== 'darwin')(
  'rejects an override, a linked launcher and an unrelated signed executable in Custom',
  async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-custom-helper-')))
    const original = Object.getOwnPropertyDescriptor(process, 'resourcesPath')
    try {
      Object.defineProperty(process, 'resourcesPath', { configurable: true, value: root })
      vi.stubEnv('ORCA_COMPUTER_MACOS_HELPER_APP_PATH', root)
      const embedded = join(
        root,
        'Orca Computer Use.app',
        'Contents',
        'MacOS',
        'orca-computer-use-macos'
      )
      await mkdir(dirname(embedded), { recursive: true })
      await symlink('/usr/bin/true', embedded)
      expect(resolveMacOSComputerUseExecutablePath()).toBe(embedded)
      await expect(verifyCustomLauncher(embedded)).rejects.toThrow(
        'Unexpected Orca Custom helper path'
      )
      await rm(embedded)
      await copyFile('/usr/bin/true', embedded)
      await expect(verifyCustomLauncher(embedded)).rejects.toThrow('signature verification failed')
    } finally {
      vi.unstubAllEnvs()
      if (original) {
        Object.defineProperty(process, 'resourcesPath', original)
      } else {
        Reflect.deleteProperty(process, 'resourcesPath')
      }
      await rm(root, { recursive: true, force: true })
    }
  }
)
