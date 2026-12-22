import { homedir } from 'node:os'
import { join } from 'node:path'

export function getTokenDir(): string {
  return join(homedir(), '.orca', 'jira-tokens')
}
