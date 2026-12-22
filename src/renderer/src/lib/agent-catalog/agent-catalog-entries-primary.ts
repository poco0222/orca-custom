import { getCatalogPlatform } from './agent-catalog-platform'
import {
  getTuiAgentLaunchCommand,
  TUI_AGENT_CONFIG
} from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { translate } from '@/i18n/i18n'
import type { AgentCatalogEntry } from './agent-catalog'

export function primaryAgentCatalogEntries(): AgentCatalogEntry[] {
  return [
    {
      id: 'claude',
      label: translate('auto.lib.agent.catalog.0708ed89f1', 'Claude'),
      cmd: 'claude',
      homepageUrl: 'https://code.claude.com/docs'
    },
    {
      id: 'claude-agent-teams',
      label: translate('auto.lib.agent.catalog.bf53f09bf8', 'Claude Agent Teams'),
      cmd: getTuiAgentLaunchCommand(TUI_AGENT_CONFIG['claude-agent-teams'], getCatalogPlatform()),
      homepageUrl: 'https://code.claude.com/docs/en/agent-teams'
    },
    {
      id: 'codex',
      label: translate('auto.lib.agent.catalog.760bc6883d', 'Codex'),
      cmd: 'codex',
      homepageUrl: 'https://github.com/openai/codex'
    },
    {
      id: 'grok',
      label: translate('auto.lib.agent.catalog.0baad2d5d2', 'Grok'),
      cmd: 'grok',
      homepageUrl: 'https://x.ai/cli'
    },
    {
      id: 'dsh',
      label: translate('auto.lib.agent.catalog.dsh_label', 'DeepSeek Harness'),
      cmd: 'dsh-tui',
      searchAliases: ['deepseek', 'dsh', 'dst', 'deepseek harness'],
      homepageUrl: 'https://deepseek-harness.github.io/deepseek-harness/'
    },
    {
      id: 'gemini',
      label: translate('auto.lib.agent.catalog.12e6baa4f7', 'Gemini'),
      cmd: 'gemini',
      homepageUrl: 'https://github.com/google-gemini/gemini-cli'
    },
    {
      id: 'antigravity',
      label: translate('auto.lib.agent.catalog.691dd11789', 'Antigravity'),
      cmd: 'agy',
      searchAliases: ['agy'],
      homepageUrl: 'https://antigravity.google/docs/getting-started?tab=cli'
    }
  ]
}
