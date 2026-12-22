// ACP has no standard skill delivery; use each agent's per-process configuration.

import { hasReachedAppVersion } from '../../../shared/app-lifecycle/identity/app-version'
import type { NativeChatSkillRoot } from '../../native-chat/native-chat-skill-roots'

export type AcpSkillRootsInput = {
  roots: readonly NativeChatSkillRoot[]
  version: string | null
  env: Readonly<Record<string, string>>
}

export type AcpSkillRootsLaunch = {
  /** The roots the agent loads; the rest reach it only through its instructions. */
  loaded: readonly NativeChatSkillRoot[]
  pluginDirs: readonly string[]
  /** After the agent's own arguments. */
  args?: readonly string[]
  env?: Record<string, string>
}

/** Null: the agent loads none of the roots. */
export type AcpSkillRootsLoader = (input: AcpSkillRootsInput) => Promise<AcpSkillRootsLaunch | null>

function pluginDirsLaunch(roots: readonly NativeChatSkillRoot[]): AcpSkillRootsLaunch | null {
  return roots.length > 0
    ? { loaded: roots, pluginDirs: roots.map((root) => root.pluginDir) }
    : null
}

// Unknown flags stop Grok; 1.0.44 is the oldest verified plugin-dir release.
const GROK_PLUGIN_DIR_FIRST_VERSION = '1.0.44'

// Grok 1.0.77 plugin folders skip linked skills (entries or the whole skills/), so those are listed instead.
export const loadGrokSkillRoots: AcpSkillRootsLoader = async ({ roots, version }) =>
  version !== null && hasReachedAppVersion(version, GROK_PLUGIN_DIR_FIRST_VERSION)
    ? pluginDirsLaunch(roots.filter((root) => !root.linksOut))
    : null

// OMP 18.1.5–18.1.8 accept plugin-dir but skip its skills by default, so they load none.
const OMP_PLUGIN_SKILLS_SKIPPED = { first: '18.1.5', after: '18.1.9' }

export const loadOmpSkillRoots: AcpSkillRootsLoader = async ({ roots, version }) =>
  version !== null &&
  hasReachedAppVersion(version, OMP_PLUGIN_SKILLS_SKIPPED.first) &&
  !hasReachedAppVersion(version, OMP_PLUGIN_SKILLS_SKIPPED.after)
    ? null
    : pluginDirsLaunch(roots)

// Copilot adds these to its own skill folders and follows linked skills; the list is comma-separated.
export const loadCopilotSkillRoots: AcpSkillRootsLoader = async ({ roots, env }) => {
  const loaded = roots.filter((root) => !root.skillsRoot.includes(','))
  if (loaded.length === 0) {
    return null
  }
  const dirs = loaded.map((root) => root.skillsRoot).join(',')
  const inherited = env.COPILOT_SKILLS_DIRS?.trim()
  return {
    loaded,
    pluginDirs: [],
    env: { COPILOT_SKILLS_DIRS: inherited ? `${inherited},${dirs}` : dirs }
  }
}

// Auggie, like Pi, loads each skills folder `--skill` names, following linked skills.
export const loadAuggieSkillRoots: AcpSkillRootsLoader = async ({ roots }) =>
  roots.length > 0
    ? { loaded: roots, pluginDirs: [], args: roots.flatMap((root) => ['--skill', root.skillsRoot]) }
    : null
