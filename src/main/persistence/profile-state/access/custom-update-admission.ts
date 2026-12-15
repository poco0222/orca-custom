import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ProfileStateAccessError } from './profile-state-access-error'
import { hasCode } from './profile-state-access-owner'

// Desktop and CLI gate before entry. Recheck independent hosts after acquiring the profile
// lease, so the installer sees every host that crossed the gate before it closed.
export async function guardCustomUpdate(root: string, desktopBackend = false): Promise<void> {
  if (
    process.platform !== 'darwin' ||
    (process.env.ORCA_CUSTOM_CLI !== '1' && !process.execPath.includes('/Orca Custom.app/'))
  ) {
    return
  }
  const updates = join(root, '../../../DevTools/apps/orca-custom/updates.noindex')
  let raw: string
  try {
    raw = await readFile(join(updates, 'active.json'), 'utf8')
  } catch (error) {
    if (hasCode(error, 'ENOENT')) {
      return
    }
    throw error
  }
  const record = JSON.parse(raw)
  if (
    desktopBackend &&
    ['trial', 'committed'].includes(record.phase) &&
    /^[0-9a-f-]{36}$/.test(record.id)
  ) {
    const owner = Number(await readFile(join(updates, `${record.id}.trial`), 'utf8'))
    if (owner === process.pid || owner === process.ppid) {
      return
    }
  }
  throw new ProfileStateAccessError('Orca Custom update in progress')
}
