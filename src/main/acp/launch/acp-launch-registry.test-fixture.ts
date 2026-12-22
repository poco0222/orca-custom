import { join } from 'node:path'
import { OMP_ACP_DIALECT } from '../acp-dialects/omp-dialect'
import { OPENCODE_REACTIVE_ACP_DIALECT } from '../acp-dialects/opencode-dialect'
import { directoryAccountBinding } from './acp-account-binding'
import { openCodeAcpAccountBinding } from '../../opencode/accounts/opencode-structured-account-home'
import { noteProfileSignIn } from '../../managed-data-accounts/profile-sign-in-marks'
import { scrubOpenCodeAcpEnvironment } from '../../opencode/acp/opencode-acp-environment'
import { compareAppVersions } from '../../../shared/app-lifecycle/identity/app-version'
import {
  OPENCODE_MODEL_LISTING_ARGS,
  parseOpenCodeModelListing
} from '../../opencode/model-launch/opencode-model-catalog-listing'
import { openCodeModelConfigFiles } from '../../opencode/model-launch/opencode-model-config-files'
import { readOpenCodeConfigModelEfforts } from '../../opencode/model-launch/opencode-config-model-efforts'

import { agentSessionSetupFor } from '../../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import { loadOmpSkillRoots, type AcpSkillRootsLoader } from './acp-skill-roots'
import { readOpenCodeInlineConfig } from '../../opencode/opencode-inline-config'
import { hasReachedAppVersion } from '../../../shared/app-lifecycle/identity/app-version'
import {
  deliverAppendSystemPromptInstructions,
  deliverOpenCodeInstructions
} from './acp-instructions'

import { OPENCODE_SESSION_HISTORY } from '../../opencode/transcripts/opencode-session-history'
import { OPENCODE_TRANSCRIPT_IMPORT } from '../../opencode/transcripts/opencode-transcript-import'
import { assertOpenCodeCopyUsesLocalStore } from '../../../shared/agent-launch/startup/opencode-launch-command'
import { ompAgentDir, readOmpMcpServers } from '../../omp/omp-mcp-servers'
import { OMP_SESSION_HISTORY } from '../../omp/omp-session-history'
import { OMP_TRANSCRIPT_IMPORT } from '../../omp/omp-transcript-import'
import { COPILOT_LAUNCH_SPEC } from '../../copilot/copilot-acp-launch-spec'
import { CURSOR_LAUNCH_SPEC } from '../../cursor/cursor-acp-launch-spec'
import { HERMES_LAUNCH_SPEC } from '../../hermes/hermes-acp-launch-spec'
import { KILO_LAUNCH_SPEC } from '../../kilo/kilo-acp-launch-spec'
import { MIMO_LAUNCH_SPEC } from '../../mimo/mimo-acp-launch-spec'
import type { AcpLaunchSpec } from './acp-launch-contract'
import { OPENCODE_MINIMUM_VERSIONS, OPENCODE2_MINIMUM_VERSIONS } from './acp-minimum-versions'

import { ACP_LAUNCH_SPECS } from './acp-launch-registry'

/** Extend inline skill paths only when the existing configuration can be preserved. */
function withOpenCodeSkillsPaths(
  content: string | undefined,
  skillsRoots: readonly string[]
): string | null {
  const config = readOpenCodeInlineConfig(content)
  if (!config) {
    return null
  }
  const skills: unknown = config.skills
  // OpenCode 2.x also accepts a bare path/URL list.
  if (Array.isArray(skills)) {
    return JSON.stringify({ ...config, skills: [...skills, ...skillsRoots] })
  }
  if (skills === undefined) {
    return JSON.stringify({ ...config, skills: { paths: [...skillsRoots] } })
  }
  if (typeof skills !== 'object' || skills === null) {
    return null
  }
  const paths: unknown = 'paths' in skills ? skills.paths : []
  return Array.isArray(paths)
    ? JSON.stringify({ ...config, skills: { ...skills, paths: [...paths, ...skillsRoots] } })
    : null
}

// OpenCode 1.x replaces user skill paths; 2.x merges inline paths with configured lists.
const OPENCODE_MERGED_SKILL_PATHS_FIRST_VERSION = '2.0.14'

const loadOpenCodeSkillRoots: AcpSkillRootsLoader = async ({ roots, env, version }) => {
  if (
    roots.length === 0 ||
    version === null ||
    !hasReachedAppVersion(version, OPENCODE_MERGED_SKILL_PATHS_FIRST_VERSION)
  ) {
    return null
  }
  const content = withOpenCodeSkillsPaths(
    env.OPENCODE_CONFIG_CONTENT,
    roots.map((root) => root.skillsRoot)
  )
  return content === null
    ? null
    : { loaded: roots, pluginDirs: [], env: { OPENCODE_CONFIG_CONTENT: content } }
}

// 1.x serves in-process; 2.x passes this environment to a private serve --stdio child.
function openCodeLaunchSpec(
  row: Pick<AcpLaunchSpec, 'agent' | 'command' | 'minimumVersions' | 'modelDiscovery'>
): AcpLaunchSpec {
  return {
    ...row,
    // No bypass flag; full access approves permission requests individually.
    args: () => ['acp'],
    // 1.x cannot answer ACP questions; 2.x ignores this guard and negotiates form support.
    env: { OPENCODE_CLIENT: 'acp', OPENCODE_ENABLE_QUESTION_TOOL: 'false' },
    scrubEnvironment: (env, inherited) => scrubOpenCodeAcpEnvironment(env, inherited),
    dialect: OPENCODE_REACTIVE_ACP_DIALECT,
    historyCatchUp: 'user-message-id',
    loginCommand: agentSessionSetupFor(row.agent)?.loginCommand ?? [],
    account: openCodeAcpAccountBinding(),
    onAuthObserved: (signedIn, launch) => noteProfileSignIn(row.agent, launch.env, signedIn),
    installDirectories: ({ homePath }) => [join(homePath, '.opencode', 'bin')],
    modelConfigFiles: openCodeModelConfigFiles,
    modelConfigEfforts: readOpenCodeConfigModelEfforts,
    skillRoots: loadOpenCodeSkillRoots,
    instructions: deliverOpenCodeInstructions,
    compaction: true,
    assertCopyLaunchArgs: assertOpenCodeCopyUsesLocalStore,
    transcriptImport: OPENCODE_TRANSCRIPT_IMPORT,
    sessionHistory: OPENCODE_SESSION_HISTORY
  }
}

const OPENCODE_LAUNCH_SPEC = openCodeLaunchSpec({
  agent: 'opencode',
  command: 'opencode',
  minimumVersions: OPENCODE_MINIMUM_VERSIONS,
  // 1.x lists via CLI; 2.x requires a disposable session.
  modelDiscovery: {
    kind: 'command',
    args: OPENCODE_MODEL_LISTING_ARGS,
    parse: parseOpenCodeModelListing,
    listingNamesConfiguredModel: false,
    // 2.x and later reject `--verbose`, and their listings omit providers that report after startup.
    supportsVersion: (version) => compareAppVersions(version, '2.0.0') < 0,
    otherReleasesListInSession: true
  }
})

// opencode2 is the installer's 2.x alias; both names share accounts and history.
const OPENCODE2_LAUNCH_SPEC = openCodeLaunchSpec({
  agent: 'opencode2',
  command: 'opencode2',
  minimumVersions: OPENCODE2_MINIMUM_VERSIONS,
  modelDiscovery: { kind: 'session', listingNamesConfiguredModel: false }
})

const OMP_LAUNCH_SPEC: AcpLaunchSpec = {
  agent: 'omp',
  command: 'omp',
  // Full access approves permission requests individually.
  args: ({ pluginDirs, model }) => [
    'acp',
    ...pluginDirs.flatMap((dir) => ['--plugin-dir', dir]),
    ...(model ? ['--model', model] : [])
  ],
  // ACP takes listed provider/id values only; the CLI also resolves roles, fallbacks and :level.
  launchesWithModel: true,
  // Answering forms marks the session as having a UI, so `pty: true` bash would open a TUI
  // overlay ACP cannot draw and fail; OMP's own headless modes set this too.
  env: { PI_NO_PTY: '1' },
  dialect: OMP_ACP_DIALECT,
  loginCommand: agentSessionSetupFor('omp')?.loginCommand ?? [],
  account: directoryAccountBinding('PI_CODING_AGENT_DIR', (homePath) =>
    join(homePath, '.omp', 'agent')
  ),
  installDirectories: () => [],
  // First release verified to serve ACP.
  minimumVersions: ['17.0.5'],
  // CLI listings include disabled models; use a disposable session (OMP cannot delete sessions).
  modelDiscovery: {
    kind: 'session',
    listingNamesConfiguredModel: false,
    argsInSessionFolder: (folder, args) => [...args, '--session-dir', folder]
  },
  // Custom providers live in models.yml; enabledModels and disabledProviders in config.yml.
  // The account binding always sets PI_CODING_AGENT_DIR.
  modelConfigFiles: ({ env }) => {
    const agentDir = ompAgentDir(env)
    return agentDir
      ? ['models.yml', 'models.yaml', 'config.yml', 'config.yaml'].map((name) =>
          join(agentDir, name)
        )
      : []
  },
  skillRoots: loadOmpSkillRoots,
  ownMcpServers: readOmpMcpServers,
  instructions: deliverAppendSystemPromptInstructions,
  compaction: true,
  compactionInstructions: true,
  transcriptImport: OMP_TRANSCRIPT_IMPORT,
  sessionHistory: OMP_SESSION_HISTORY
}

const fixtureSpecs: readonly AcpLaunchSpec[] = [
  ...ACP_LAUNCH_SPECS,
  OPENCODE_LAUNCH_SPEC,
  OPENCODE2_LAUNCH_SPEC,
  OMP_LAUNCH_SPEC,
  COPILOT_LAUNCH_SPEC,
  CURSOR_LAUNCH_SPEC,
  HERMES_LAUNCH_SPEC,
  KILO_LAUNCH_SPEC,
  MIMO_LAUNCH_SPEC
]

export function acpLaunchSpecFor(agent: string): AcpLaunchSpec | null {
  return fixtureSpecs.find((spec) => spec.agent === agent) ?? null
}
