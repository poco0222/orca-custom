import { join } from 'node:path'
import { GROK_ACP_DIALECT } from '../acp-dialects/grok-dialect'
import { directoryAccountBinding } from './acp-account-binding'
import { compareAppVersions } from '../../../shared/app-lifecycle/identity/app-version'
import { agentCliMinimumVersion } from '../../agent-launch/preflight/agent-cli-minimum-version'
import { readGrokModelCatalog } from '../acp-dialects/grok-model-catalog'
import { agentSessionSetupFor } from '../../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import { GROK_SESSION_HISTORY } from '../../grok/grok-session-history'
import { resolveGrokHomeDir } from '../../../shared/agent-hook-listener/providers/grok/grok-session-paths'
import { GROK_TRANSCRIPT_IMPORT } from '../../grok/grok-transcript-import'
import { ANTIGRAVITY_LAUNCH_SPEC } from '../../antigravity/antigravity-acp-launch-spec'
import { GEMINI_LAUNCH_SPEC } from '../../gemini/gemini-acp-launch-spec'
import { DSH_LAUNCH_SPEC } from '../../dsh/dsh-acp-launch-spec'
import type { AcpLaunchSpec } from './acp-launch-contract'
import { loadGrokSkillRoots } from './acp-skill-roots'
import { deliverGrokInstructions } from './acp-instructions'

const GROK_LAUNCH_SPEC: AcpLaunchSpec = {
  agent: 'grok',
  command: 'grok',
  args: ({ fullAccess, pluginDirs }) => [
    'agent',
    ...(fullAccess ? ['--always-approve'] : []),
    ...pluginDirs.flatMap((dir) => ['--plugin-dir', dir]),
    'stdio'
  ],
  env: {},
  dialect: GROK_ACP_DIALECT,
  historyCatchUp: 'prompt-id',
  loginCommand: agentSessionSetupFor('grok')?.loginCommand ?? [],
  // Prefer the launch environment's API key, then cached sign-in; never prompt interactively.
  authMethod: ({ advertised, env }) =>
    env.XAI_API_KEY?.trim() && advertised.includes('xai.api_key')
      ? 'xai.api_key'
      : advertised.includes('cached_token')
        ? 'cached_token'
        : undefined,
  account: directoryAccountBinding('GROK_HOME', (homePath) => join(homePath, '.grok')),
  installDirectories: ({ env }) => (env.GROK_HOME ? [join(env.GROK_HOME, 'bin')] : []),
  // initialize's currentModelId is the user-level default every new session opens on.
  modelDiscovery: {
    kind: 'initialize',
    read: readGrokModelCatalog,
    listingNamesConfiguredModel: true
  },
  // Without a working sign-in (e.g. a stale token) grok lists only Auto; signing in rewrites auth.json.
  // Picking a default in grok rewrites config.toml's models.default.
  modelConfigFiles: ({ env, homePath }) => [
    join(resolveGrokHomeDir(env, homePath), 'auth.json'),
    join(resolveGrokHomeDir(env, homePath), 'config.toml')
  ],
  skillRoots: loadGrokSkillRoots,
  instructions: deliverGrokInstructions,
  compaction: true,
  transcriptImport: GROK_TRANSCRIPT_IMPORT,
  sessionHistory: GROK_SESSION_HISTORY
}

export const ACP_LAUNCH_SPECS: readonly AcpLaunchSpec[] = [
  GROK_LAUNCH_SPEC,
  ANTIGRAVITY_LAUNCH_SPEC,
  GEMINI_LAUNCH_SPEC,
  DSH_LAUNCH_SPEC
]

export function acpLaunchSpecFor(agent: string): AcpLaunchSpec | null {
  return ACP_LAUNCH_SPECS.find((spec) => spec.agent === agent) ?? null
}

/** True when the CLI meets the agent's launch floor and failed only Auto's higher version gate. */
export function acpAutoVersionFallbackAllowed(
  agent: string,
  installed: string,
  minimum: string
): boolean {
  return acpSpecAllowsAutoVersionFallback(acpLaunchSpecFor(agent), installed, minimum)
}

export function acpSpecAllowsAutoVersionFallback(
  spec: Pick<AcpLaunchSpec, 'minimumVersions' | 'permissionModeConfig'> | null,
  installed: string,
  minimum: string
): boolean {
  const autoMinimum = spec?.permissionModeConfig?.minimumVersion
  if (!autoMinimum || minimum !== autoMinimum) {
    return false
  }
  const launchMinimum = agentCliMinimumVersion(installed, spec.minimumVersions ?? [])
  return launchMinimum === null || compareAppVersions(installed, launchMinimum) >= 0
}
