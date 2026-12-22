import {
  checkedClaudeSlot,
  primaryClaudeDir,
  workSlot
} from '../../claude-accounts/runtime-auth/primary-claude'
import { basename, dirname, join } from 'node:path'
import {
  agentSessionAccountHomesEqual,
  requireLegacyAgentSessionAccountHome
} from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { getClaudeProfileRouter } from '../../claude-accounts/profiles/routing/claude-profile-installed-router'
import { AgentConversationCopyError } from '../../native-chat/conversation-adoption/agent-conversation-copy-error'
import type { StructuredAgentSessionAdapter } from '../../native-chat/agent-session-wire/providers/structured-agent-session-adapter'
import type { StructuredAgentSessionConversationCopyInput } from '../../native-chat/agent-session-wire/providers/structured-agent-session-conversation-copy-input'
import { resolveSessionFilePath } from '../../native-chat/session-file-resolver'
import {
  claudeLaunchAccountHome,
  followsDesktopClaudeSelection
} from '../structured/launch/claude-launch-account'
import { claudeLastLaunchedHome } from '../structured/launch/claude-structured-launch-home'
import { materializeClaudeConversationTranscript } from './claude-rewind-transcript'

type LaunchEnv = () => Promise<Record<string, string>> | Record<string, string>

export function createClaudeConversationCopier(
  resolveLaunchEnv: LaunchEnv
): NonNullable<StructuredAgentSessionAdapter['copyConversation']> {
  return (input) => copyClaudeConversation(input, resolveLaunchEnv)
}

export async function copyClaudeConversation(
  input: StructuredAgentSessionConversationCopyInput,
  resolveLaunchEnv: LaunchEnv = () => ({})
): ReturnType<NonNullable<StructuredAgentSessionAdapter['copyConversation']>> {
  const checkpoint = input.checkpoint
  const sourceSessionId =
    checkpoint?.beforeMessage?.sessionId ??
    checkpoint?.rootMessage?.sessionId ??
    checkpoint?.throughMessage?.sessionId
  const unavailable = () =>
    new AgentConversationCopyError(
      'Claude could not find the saved context for this response. Open the source chat and try again.'
    )
  if (!checkpoint || !sourceSessionId) {
    throw unavailable()
  }
  const signal = AbortSignal.any([
    AbortSignal.timeout(60_000),
    ...(input.signal ? [input.signal] : [])
  ])
  const recordHome = requireLegacyAgentSessionAccountHome(input.accountHome).path
  const { destinationHome, homes } = await copyHomes(input, recordHome, resolveLaunchEnv)
  for (const home of homes) {
    signal.throwIfAborted()
    const sourcePath = await resolveSessionFilePath(
      'claude',
      sourceSessionId,
      { claudeProjectsDir: join(home, 'projects'), strictErrors: true },
      signal
    )
    if (!sourcePath) {
      continue
    }
    return (
      (await materializeClaudeConversationTranscript({
        sourcePath,
        sourceSessionId,
        checkpoint,
        destinationDirectory: join(destinationHome, 'projects', basename(dirname(sourcePath))),
        title: input.title,
        signal
      })) ?? Promise.reject(unavailable())
    )
  }
  throw unavailable()
}

async function copyHomes(
  input: StructuredAgentSessionConversationCopyInput,
  recordHome: string,
  resolveLaunchEnv: LaunchEnv
) {
  // A packaged chat stays bound to its slot even after the desktop selection changes.
  const primary = primaryClaudeDir()
  if (workSlot()) {
    try {
      if (
        requireLegacyAgentSessionAccountHome(input.accountHome).variable !== 'CLAUDE_CONFIG_DIR' ||
        (input.record &&
          !agentSessionAccountHomesEqual(input.record.accountHome, input.accountHome))
      ) {
        throw new Error('Conflicting Claude account binding')
      }
      const destinationHome = checkedClaudeSlot(recordHome).dir
      return { destinationHome, homes: [destinationHome] }
    } catch (cause) {
      throw new AgentConversationCopyError(
        'The Claude environment for this chat is unavailable. Check its account before branching.',
        { cause }
      )
    }
  }
  if (primary) {
    return { destinationHome: primary, homes: [primary] }
  }
  const launchEnv = await resolveLaunchEnv()
  const router = getClaudeProfileRouter()
  const destinationHome = await claudeLaunchAccountHome(
    router,
    launchEnv,
    recordHome,
    await followsDesktopClaudeSelection(launchEnv)
  )
  const lastLaunchedHome = input.record && claudeLastLaunchedHome(input.record)
  const homes = new Set([
    destinationHome,
    ...(lastLaunchedHome ? [lastLaunchedHome] : []),
    recordHome,
    ...(router ? [...router.accountHomes(), router.systemDefaultHome()] : [])
  ])
  return { destinationHome, homes }
}
