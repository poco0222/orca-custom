import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { CUSTOM_BUILD } from '../../shared/custom-build'
import type { CustomDisplayVersion } from '../../shared/updater/update-status-types'

async function readJson(resources: string, name: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(join(resources, 'orca-custom', name), 'utf8'))
  } catch {
    return null
  }
}

function field(value: unknown, key: string): unknown {
  return value && typeof value === 'object' ? Reflect.get(value, key) : undefined
}

/** Display only: install, signing and compatibility checks keep using the real release identity. */
export async function readCustomDisplayVersion(
  resources: string
): Promise<CustomDisplayVersion | null> {
  const [release, display] = await Promise.all([
    readJson(resources, 'release.json'),
    readJson(resources, 'display-version.json')
  ])
  const base = field(release, 'version')
  const serial = field(release, 'serial')
  if (
    typeof base !== 'string' ||
    !/^\d+\.\d+\.\d+$/.test(base) ||
    typeof serial !== 'number' ||
    !Number.isSafeInteger(serial) ||
    serial <= 0
  ) {
    return null
  }
  const label = field(display, 'version')
  // Packages from before display labels keep their release id.
  return typeof label === 'string' && /^\d+\.\d+\.\d+(?: RC[1-9]\d*)?$/.test(label)
    ? { display: `${label} (r${serial})`, base }
    : { display: `${base}-r${serial}`, base }
}

let current: Promise<CustomDisplayVersion | null> | undefined
export function currentCustomDisplayVersion(): Promise<CustomDisplayVersion | null> {
  current ??= readCustomDisplayVersion(process.resourcesPath)
  return current
}

let about: CustomDisplayVersion | null | undefined
/** The about panel is set synchronously, so repaint it once the packaged label has loaded. */
export function customAboutVersion(repaint: () => void): CustomDisplayVersion | null {
  if (CUSTOM_BUILD && about === undefined) {
    about = null
    void currentCustomDisplayVersion().then((version) => {
      if (version) {
        about = version
        repaint()
      }
    })
  }
  return about ?? null
}

export async function candidateDisplayVersion(
  updates: string,
  id: string | undefined
): Promise<string | undefined> {
  const match = id?.match(/^(\d+\.\d+\.\d+)-r(\d+)$/)
  if (!id || !match) {
    return undefined
  }
  const found = await readCustomDisplayVersion(
    join(updates, id, 'Orca Custom.app/Contents/Resources')
  )
  // A label from any other package must never describe this target.
  return found?.base === match[1] &&
    (found.display === id || found.display.endsWith(` (r${match[2]})`))
    ? found.display
    : undefined
}
