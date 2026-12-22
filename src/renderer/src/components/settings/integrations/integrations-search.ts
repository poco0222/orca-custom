import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from '../search/settings-search-keywords'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
// Provider rows carry these ids so search results can scroll to and highlight them.
export const INTEGRATION_SETTING_TARGET_IDS = {
  github: 'integrations-github',
  gitea: 'integrations-gitea'
} as const

export const getIntegrationsPaneSearchEntries = createLocalizedCatalog(() => [
  {
    targetSectionId: INTEGRATION_SETTING_TARGET_IDS.github,
    title: translate(
      'auto.components.settings.integrations.search.a17a94d0b0',
      'GitHub integration'
    ),
    description: translate(
      'auto.components.settings.integrations.search.7166b9090c',
      'GitHub authentication via the gh CLI.'
    ),
    keywords: [
      ...translateSearchKeyword(
        'auto.components.settings.integrations.search.b79c21bd42',
        'github'
      ),
      ...translateSearchKeyword('auto.components.settings.integrations.search.41ccade05c', 'gh'),
      ...translateSearchKeyword(
        'auto.components.settings.integrations.search.c450244ad7',
        'integration'
      )
    ]
  },
  {
    targetSectionId: INTEGRATION_SETTING_TARGET_IDS.gitea,
    title: translate(
      'auto.components.settings.integrations.search.86a08aa60c',
      'Gitea integration'
    ),
    description: translate(
      'auto.components.settings.integrations.search.d0d019dc29',
      'Gitea authentication via API token environment variables.'
    ),
    keywords: [
      ...translateSearchKeyword('auto.components.settings.integrations.search.129fc59aa8', 'gitea'),
      ...translateSearchKeyword(
        'auto.components.settings.integrations.search.33180e8c10',
        'self-hosted'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.integrations.search.c450244ad7',
        'integration'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.integrations.search.8c568d761c',
        'pull request'
      ),
      ...translateSearchKeyword(
        'auto.components.settings.integrations.search.2ec2bd328c',
        'api token'
      )
    ]
  }
])
