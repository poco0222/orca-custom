import type { Translate } from '@/i18n/use-translate'
import { ACCOUNTS_SECTION_IDS, getAccountsGrokSearchEntries } from '../accounts-search'

export type RemoteCliUsageProvider = 'grok'

export const REMOTE_CLI_PROVIDER_META = {
  grok: {
    sectionId: ACCOUNTS_SECTION_IDS.grok,
    agent: 'grok',
    docsUrl: 'https://docs.x.ai/build/overview'
  }
} as const satisfies Record<
  RemoteCliUsageProvider,
  { sectionId: string; agent: string; docsUrl: string }
>

export function remoteCliSearchKeywords(): string[] {
  return getAccountsGrokSearchEntries().flatMap((entry) => entry.keywords ?? [])
}

export function remoteCliHeaderCopy(
  hostLabel: string,
  t: Translate
): { title: string; description: string; linkLabel: string } {
  return {
    title: t('auto.components.settings.GrokAccountsSection.a1b2c3d4e5', 'Grok (xAI)'),
    description: t(
      'auto.components.settings.RemoteCliUsageAccountsSection.grokSubtitle',
      'Shows Grok CLI usage reported by {{server}}.',
      { server: hostLabel }
    ),
    linkLabel: t('auto.components.settings.GrokAccountsSection.0d8e77bc40', 'Grok CLI docs')
  }
}

export function remoteCliSignedOutCopy(
  hostLabel: string,
  t: Translate
): { title: string; detail: string } {
  return {
    title: t(
      'auto.components.settings.RemoteCliUsageAccountsSection.grokSignedOut',
      'Not signed in to Grok CLI on {{server}}',
      { server: hostLabel }
    ),
    detail: t(
      'auto.components.settings.RemoteCliUsageAccountsSection.grokSignedOutHelp',
      'Run grok login on {{server}}, then click Refresh usage here.',
      { server: hostLabel }
    )
  }
}
