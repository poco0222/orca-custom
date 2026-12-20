import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export const CODEX_BACKGROUND_COMPACTION_SETTING_SECTION_ID = 'chat-codex-background-compaction'

export function getCodexBackgroundCompactionSearchEntry() {
  return {
    targetSectionId: CODEX_BACKGROUND_COMPACTION_SETTING_SECTION_ID,
    title: translate(
      'components.settings.nativeChat.codexBackgroundCompactionTitle',
      'Codex background context compaction'
    ),
    description: translate(
      'components.settings.nativeChat.codexBackgroundCompactionCopy',
      "Experimental, Codex 0.163.0+. Prepares context summaries while Codex works; precomputed summaries count toward usage even if the chat ends before compacting. Your own Codex config takes precedence. Applies the next time a chat's agent starts or resumes normally, without interrupting running work."
    ),
    keywords: [
      ...translateSearchKeyword(
        'components.settings.nativeChat.codexBackgroundCompactionSearchCodex',
        'codex'
      ),
      ...translateSearchKeyword(
        'components.settings.nativeChat.codexBackgroundCompactionSearchCompact',
        'compact'
      ),
      ...translateSearchKeyword(
        'components.settings.nativeChat.codexBackgroundCompactionSearchBackground',
        'background'
      ),
      ...translateSearchKeyword(
        'components.settings.nativeChat.codexBackgroundCompactionSearchContext',
        'context'
      )
    ]
  }
}
