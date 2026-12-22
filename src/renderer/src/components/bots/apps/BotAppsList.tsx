// Add apps' list for the view the chips (or "N added") picked, or for a search.
import React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  BOT_APP_CATEGORIES,
  botAppCategoryName,
  directAppLine,
  matchesAppQuery,
  type BotAppCategory
} from './bot-app-catalog'
import { BotAppCaption, BotAppGrid } from './BotAppRow'
import { BotAppsAddedList, type BotAddedSources } from './BotAppsAdded'
import type { BotAppsView } from './BotAppsChips'
import { CustomAppRow, type CustomApp, type DirectRow } from './BotAppsRows'

export function BotAppsList({
  view,
  query,
  direct,
  renderDirect,
  custom,
  onCustom,
  added,
  onManage,
  noMatch
}: {
  view: BotAppsView
  query: string
  /** Every app with a direct route the bot can be given, in DIRECT_APPS order. */
  direct: readonly DirectRow[]
  renderDirect: (row: DirectRow) => React.JSX.Element
  custom: readonly CustomApp[]
  onCustom: (id: CustomApp['id']) => void
  added: BotAddedSources
  onManage: () => void
  noMatch: (where: 'all' | 'mine' | BotAppCategory) => React.JSX.Element
}): React.JSX.Element {
  const t = useTranslate()
  const customRow = (app: CustomApp): React.JSX.Element => (
    <CustomAppRow key={app.id} app={app} onOpen={onCustom} onManage={onManage} />
  )
  const customTitle = t('bots.apps.custom.name', 'Custom')
  const appsTitle = t('bots.apps.appsCaption', 'Apps')

  if (view === 'mine') {
    return (
      <BotAppsAddedList
        sources={added}
        query={query}
        renderDirect={renderDirect}
        onManage={onManage}
        empty={noMatch('mine')}
      />
    )
  }
  if (query.trim() !== '') {
    const hits =
      view === 'custom'
        ? []
        : direct.filter(
            (row) =>
              (view === 'all' || row.app.category === view) &&
              matchesAppQuery(query, row.name, directAppLine(row.app))
          )
    const customHits =
      view === 'all' || view === 'custom'
        ? custom.filter((app) => matchesAppQuery(query, app.name, app.line))
        : []
    const where = view === 'all' || view === 'custom' ? 'all' : view
    const found = hits.length + customHits.length
    if (found === 0) {
      return noMatch(where)
    }
    return (
      <section aria-label={appsTitle}>
        <BotAppCaption title={appsTitle} count={found} />
        <BotAppGrid>
          {hits.map(renderDirect)}
          {customHits.map(customRow)}
        </BotAppGrid>
      </section>
    )
  }
  const customSection = (
    <section aria-label={customTitle}>
      <BotAppCaption title={customTitle} />
      <BotAppGrid>{custom.map(customRow)}</BotAppGrid>
    </section>
  )
  if (view === 'custom') {
    return customSection
  }
  if (view !== 'all') {
    const rows = direct.filter((row) => row.app.category === view)
    const title = botAppCategoryName(view)
    return (
      <section aria-label={title}>
        <BotAppCaption title={title} count={rows.length} />
        <BotAppGrid>{rows.map(renderDirect)}</BotAppGrid>
      </section>
    )
  }
  // One grid in category order: the chips do the grouping, so no row is left half empty.
  const ordered = BOT_APP_CATEGORIES.flatMap((category) =>
    direct.filter((row) => row.app.category === category)
  )
  return (
    <>
      {ordered.length > 0 ? (
        <section aria-label={appsTitle}>
          <BotAppCaption title={appsTitle} count={ordered.length} />
          <BotAppGrid>{ordered.map(renderDirect)}</BotAppGrid>
        </section>
      ) : null}
      {customSection}
    </>
  )
}
