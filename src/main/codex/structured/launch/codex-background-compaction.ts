import {
  hasReachedAppVersion,
  isPrereleaseAppVersion
} from '../../../../shared/app-lifecycle/identity/app-version'
import { isPlainObject } from '../../../agent-hooks/installation/configuration/hooks-json-read'
import type { StructuredAgentSessionLogger } from '../../../native-chat/agent-session-wire/host/structured-agent-session-logger'
import type { CodexAppServerConnection } from '../../app-server/codex-app-server-connection-types'
import type {
  CodexSession,
  CodexStructuredLaunch
} from '../session-lifecycle/codex-structured-session-state'
import { withCodexBotToolsAndSkills } from './codex-bot-tools-fit'
import { parseCodexInitializeVersion } from './codex-cli-freshness-probes'

const FEATURE = 'features.async_compaction'
const LIMIT = 'model_auto_compact_token_limit'

function hasOverride(record: Record<string, unknown>): boolean {
  return (
    Object.keys(record).some((key) => key === FEATURE || key.startsWith(`${FEATURE}.`)) ||
    (record.features != null &&
      (!isPlainObject(record.features) || 'async_compaction' in record.features))
  )
}

function compactionConfig(
  read: unknown,
  thread: Record<string, unknown> = {}
): Record<string, unknown> | null {
  if (
    !isPlainObject(read) ||
    !isPlainObject(read.config) ||
    hasOverride(read.config) ||
    (read.origins !== undefined && (!isPlainObject(read.origins) || hasOverride(read.origins)))
  ) {
    return null
  }
  const limit = LIMIT in thread ? thread[LIMIT] : read.config[LIMIT]
  if (limit != null && !Number.isSafeInteger(limit)) {
    return null
  }
  const custom = limit != null || (isPlainObject(read.origins) && LIMIT in read.origins)
  return {
    ...thread,
    [FEATURE]: custom ? true : { enabled: true, model_async_compact_threshold_percent: 85 }
  }
}

export async function prepareCodexThreadLaunch(
  connection: Pick<CodexAppServerConnection, 'request' | 'relay'>,
  opening: CodexStructuredLaunch,
  options: { init: unknown; log: { logger?: StructuredAgentSessionLogger; sessionId: string } }
): Promise<{ launch: CodexStructuredLaunch; backgroundCompactionAtOpen?: boolean }> {
  const skills = await withCodexBotToolsAndSkills(connection, opening, options.log)
  const { launch } = skills
  const version = parseCodexInitializeVersion(options.init) ?? launch.codexVersion
  if (
    launch.readOnly ||
    launch.ephemeral ||
    connection.relay?.reattached ||
    connection.relay?.rebuilt ||
    !version ||
    isPrereleaseAppVersion(version) ||
    !hasReachedAppVersion(version, '0.163.0')
  ) {
    return { launch }
  }
  const prepared = { launch, backgroundCompactionAtOpen: opening.backgroundCompaction === true }
  if (
    !prepared.backgroundCompactionAtOpen ||
    skills.configReadFailed ||
    hasOverride(launch.threadConfig ?? {})
  ) {
    return prepared
  }
  let read = skills.configRead
  if (!('configRead' in skills)) {
    try {
      read = await connection.request(
        'config/read',
        { cwd: launch.cwd, includeLayers: false },
        { timeoutMs: 2_000 }
      )
    } catch (error) {
      options.log.logger?.warn(
        'codex config/read failed; leaving background compaction unchanged',
        {
          scope: 'codex-background-compaction',
          sessionId: options.log.sessionId,
          error
        }
      )
      return prepared
    }
  }
  const threadConfig = compactionConfig(read, launch.threadConfig)
  return threadConfig ? { ...prepared, launch: { ...launch, threadConfig } } : prepared
}

export async function codexSessionLaunchOutgrown(
  session: CodexSession | undefined,
  outdated: boolean,
  owes: () => Promise<boolean>,
  deps: { backgroundCompaction?: () => boolean }
): Promise<'pending' | boolean | undefined> {
  if (!session || session.ended) {
    return undefined
  }
  const relay = await session.connection.relay?.launchOutgrown?.(outdated, owes)
  if (relay !== undefined) {
    return relay
  }
  if (
    session.backgroundCompactionAtOpen !== undefined &&
    deps.backgroundCompaction &&
    session.backgroundCompactionAtOpen !== deps.backgroundCompaction()
  ) {
    return !(await owes())
  }
  return undefined
}
