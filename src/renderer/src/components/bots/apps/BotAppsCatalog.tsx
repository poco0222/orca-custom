// Add apps' body: the header, the search, the chips and the list they filter, or the step an Add opened.
import React, { useCallback, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { Bot } from '../../../../../shared/bot-types'
import { type BotConnector, useBotConnectorState } from '../bot-connectors'
import { useBotTools } from '../bot-tool-checks'
import { askBotInChat } from '../webhooks/ask-bot-in-chat'
import { webhookSetUpDraft } from '../webhooks/use-webhooks-connector'
import {
  BOT_APP_CATEGORIES,
  botAppCategoryName,
  DIRECT_APPS,
  type BotAppCategory,
  type BotDirectApp
} from './bot-app-catalog'
import { BotAppBrandLogo } from './BotAppBrandLogo'
import { WebhooksStep } from './BotAppSteps'
import { CustomAppStep } from './BotAppUrlStep'
import { BotAppsAddedButton, type BotAddedSources } from './BotAppsAdded'
import { BotAppsChips, type BotAppsView } from './BotAppsChips'
import { BotAppsList } from './BotAppsList'
import { AppsCatalogFrame } from './AppsCatalogFrame'
import { BotAppsNoMatch, DirectAppRow, useCustomApps, type DirectRow } from './BotAppsRows'
import { botMcpAppUrlTag } from '../../../../../shared/bots/bot-mcp-apps'
import { botToolApps } from './bot-tool-apps'
import { botMcpAppLine } from '../../../../../shared/bots/bot-app-lines'

/** Where Add leads when it isn't Orca's own connector setup, which opens in its own dialog. */
export type BotAppsStep =
  | { kind: 'webhooks' }
  | { kind: 'mcp'; app: Extract<BotDirectApp, { route: 'mcp' }> }
  | { kind: 'custom' }

/** Mounted only while the dialog shows, so each opening starts on All apps with an empty search. */
export function BotAppsCatalog({
  bot,
  title,
  onOpenChange,
  onManage,
  onAdd,
  step,
  setStep
}: {
  bot: Bot
  title: string
  onOpenChange: (open: boolean) => void
  /** Closes the dialog for the bot's Connectors tab, where every app it has is a row. */
  onManage: () => void
  onAdd: (connector: BotConnector['id']) => void
  step: BotAppsStep | null
  setStep: (step: BotAppsStep | null) => void
}): React.JSX.Element {
  const t = useTranslate()
  const state = useBotConnectorState(bot)
  const [view, setView] = useState<BotAppsView>('all')
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const switchView = (next: BotAppsView): void => {
    if (listRef.current) {
      listRef.current.scrollTop = 0
    }
    setView(next)
  }
  const close = useCallback(() => onOpenChange(false), [onOpenChange])
  const webhooks = state.catalog.find((connector) => connector.id === 'webhooks')
  // Which apps the bot has, from its tools alone: no check starts its servers.
  const toolApps = botToolApps(useBotTools(bot, 'none').view)
  // A connector shows once it can be added or when the bot already has it.
  const direct: DirectRow[] = DIRECT_APPS.flatMap((app): DirectRow[] => {
    if (app.route === 'mcp') {
      const tool = toolApps.find((entry) => entry.app?.id === app.id)?.tool
      const tag = tool && botMcpAppUrlTag(app, tool.detail)
      return [{ app, name: app.name, added: tool !== undefined, tag: tag ?? undefined }]
    }
    const connector = state.catalog.find((entry) => entry.id === app.connector)
    if (!connector) {
      return []
    }
    const added = state.added(connector)
    return added || state.available(connector)
      ? [{ app, connector, name: connector.label, added }]
      : []
  })
  const mineDirect = direct.filter((row) => row.added)
  const byUrl = toolApps.filter((entry) => entry.app === null)
  const webhooksAdded = webhooks !== undefined && state.added(webhooks)
  const categories = BOT_APP_CATEGORIES.filter((category) =>
    direct.some((row) => row.app.category === category)
  )
  const custom = useCustomApps(
    !webhooks || !state.available(webhooks) ? 'off' : webhooksAdded ? 'added' : 'available'
  )

  const back = (): void => setStep(null)

  if (step?.kind === 'webhooks') {
    return (
      <WebhooksStep
        bot={bot}
        onBack={back}
        onClose={close}
        onSetUp={() => {
          close()
          askBotInChat(bot, webhookSetUpDraft())
        }}
      />
    )
  }
  if (step?.kind === 'mcp') {
    const { app } = step
    return (
      <CustomAppStep
        bot={bot}
        preset={{
          name: app.id,
          title: app.name,
          line: botMcpAppLine(app, t),
          url: app.url,
          variable: app.variable,
          logo: <BotAppBrandLogo app={app} size="lg" />
        }}
        onBack={back}
        onClose={close}
        onManage={onManage}
      />
    )
  }
  if (step?.kind === 'custom') {
    return <CustomAppStep bot={bot} onBack={back} onClose={close} onManage={onManage} />
  }
  const directRow = (row: DirectRow): React.JSX.Element => (
    <DirectAppRow
      key={row.name}
      bot={bot}
      row={row}
      onAdd={(picked) =>
        'connector' in picked
          ? onAdd(picked.connector.id)
          : setStep({ kind: 'mcp', app: picked.app })
      }
      onAnother={onAdd}
      onManage={onManage}
    />
  )
  const added: BotAddedSources = { direct: mineDirect, byUrl, webhooks: webhooksAdded }
  const addByUrl = (): void => setStep({ kind: 'custom' })
  const noMatch = (where: 'all' | 'mine' | BotAppCategory): React.JSX.Element => (
    <BotAppsNoMatch
      where={where}
      query={query}
      botName={bot.name}
      onClear={() => {
        setQuery('')
        searchRef.current?.focus()
      }}
      onSearchAll={() => {
        switchView('all')
        searchRef.current?.focus()
      }}
      onAddByUrl={addByUrl}
    />
  )
  const pickView = (next: BotAppsView): void => {
    switchView(next)
    setQuery('')
  }
  const searchLabel =
    view === 'mine'
      ? t('bots.apps.searchAdded', 'Search added apps')
      : t('bots.apps.search', 'Search apps')
  return (
    <AppsCatalogFrame
      title={title}
      added={
        <BotAppsAddedButton
          sources={added}
          pressed={view === 'mine'}
          onToggle={() => pickView(view === 'mine' ? 'all' : 'mine')}
        />
      }
      onClose={close}
      query={query}
      onQuery={setQuery}
      searchLabel={searchLabel}
      searchRef={searchRef}
      custom={
        <Button variant="outline" className="h-9.5 max-w-1/2" onClick={addByUrl}>
          <Plus />
          <span className="truncate">{t('bots.apps.addByUrl', 'Add by URL')}</span>
        </Button>
      }
      chips={
        <BotAppsChips
          view={view}
          onView={pickView}
          categories={categories}
          categoryName={botAppCategoryName}
        />
      }
      listRef={listRef}
    >
      <BotAppsList
        view={view}
        query={query}
        direct={direct}
        renderDirect={directRow}
        custom={custom}
        onCustom={(id) => setStep({ kind: id === 'url' ? 'custom' : 'webhooks' })}
        added={added}
        onManage={onManage}
        noMatch={noMatch}
      />
    </AppsCatalogFrame>
  )
}
