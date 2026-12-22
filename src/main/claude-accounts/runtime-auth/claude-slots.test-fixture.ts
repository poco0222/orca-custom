import { join } from 'node:path'
import { onTestFinished } from 'vitest'

export function mockClaudeSlots(root: string) {
  const ny = join(root, 'ny')
  const work = join(root, 'work')
  const values = {
    orcaCustomClaudeDir: ny,
    orcaCustomClaudeLauncher: join(ny, 'launch'),
    orcaCustomClaudeWork: { dir: work, launcher: join(work, 'launch') }
  }
  for (const [key, value] of Object.entries(values)) {
    const old = Object.getOwnPropertyDescriptor(process, key)
    Object.defineProperty(process, key, { value, configurable: true })
    onTestFinished(() => {
      if (old) {
        Object.defineProperty(process, key, old)
      } else {
        Reflect.deleteProperty(process, key)
      }
    })
  }
  return { ny, work }
}
