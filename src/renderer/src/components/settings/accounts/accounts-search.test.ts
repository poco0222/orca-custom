import { afterAll, describe, expect, it } from 'vitest'
import { setRendererUiLanguage } from '@/i18n/i18n'
import { matchesSettingsSearch } from '../search/settings-search'
import { getAccountsClaudeSearchEntries } from './accounts-claude-search'
import {
  getAccountsAntigravitySearchEntries,
  getAccountsDeepSeekSearchEntries,
  getAccountsGrokSearchEntries,
  getAccountsPaneSearchEntries
} from './accounts-search'

describe('Accounts settings section search gates cover child localized keywords', () => {
  afterAll(async () => {
    await setRendererUiLanguage('en')
  })

  it('matches German child keywords on Claude, Antigravity, and Grok section gates', async () => {
    await setRendererUiLanguage('de')

    expect(matchesSettingsSearch('Zugangsdaten', getAccountsClaudeSearchEntries())).toBe(true)
    expect(matchesSettingsSearch('Neustart', getAccountsClaudeSearchEntries())).toBe(true)
    expect(matchesSettingsSearch('Neustart', getAccountsAntigravitySearchEntries())).toBe(true)
    expect(matchesSettingsSearch('Credits', getAccountsGrokSearchEntries())).toBe(true)
    expect(matchesSettingsSearch('Zugangsdaten', getAccountsPaneSearchEntries())).toBe(true)
  })

  it('matches Japanese child keywords and preserved protocol aliases on DeepSeek and Grok', async () => {
    await setRendererUiLanguage('ja')

    expect(matchesSettingsSearch('APIキー', getAccountsDeepSeekSearchEntries())).toBe(true)
    expect(matchesSettingsSearch('api key', getAccountsDeepSeekSearchEntries())).toBe(true)
    expect(matchesSettingsSearch('クレジット', getAccountsGrokSearchEntries())).toBe(true)
    expect(matchesSettingsSearch('APIキー', getAccountsPaneSearchEntries())).toBe(true)
  })
  it('offers no account entries for providers this build removed', async () => {
    await setRendererUiLanguage('en')

    // Typo-tolerant search would match "opencode" to "codex", so check the copy itself.
    const copy = JSON.stringify(getAccountsPaneSearchEntries()).toLowerCase()
    for (const removed of ['opencode', 'minimax', 'cursor', 'copilot', 'zcode']) {
      expect(copy).not.toContain(removed)
    }
    for (const query of ['claude', 'codex', 'gemini', 'antigravity', 'grok', 'deepseek']) {
      expect(matchesSettingsSearch(query, getAccountsPaneSearchEntries())).toBe(true)
    }
  })
})
