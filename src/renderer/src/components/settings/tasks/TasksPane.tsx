import { Github } from 'lucide-react'
import {
  IntegrationStatusPill,
  type IntegrationStatusTone
} from '@/components/integrations/presentation/integration-status-pill'
import { Button } from '@/components/ui/button'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { getTasksPaneSearchKeywords } from './tasks-search'
import { useIntegrationProviderStatusRefresh } from '../../../runtime/hosts/observations/use-integration-provider-status-refresh'
import { useGitHubTaskSourceStatus, type TaskSourceStatus } from './use-github-task-source-status'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { appStoreActions } from '@/store/actions'

const STATUS_TONE: Record<TaskSourceStatus, IntegrationStatusTone> = {
  checking: 'neutral',
  ready: 'connected',
  'connect-required': 'attention',
  unavailable: 'attention'
}

function getStatusLabel(status: TaskSourceStatus, t: Translate): string {
  switch (status) {
    case 'checking':
      return t('auto.components.settings.TaskSourceProviderCard.statusChecking', 'Checking…')
    case 'ready':
      return t('auto.components.settings.TaskSourceProviderCard.statusReady', 'Ready')
    case 'connect-required':
      return t(
        'auto.components.settings.TaskSourceProviderCard.statusConnectRequired',
        'Connect required'
      )
    case 'unavailable':
      return t(
        'auto.components.settings.TaskSourceProviderCard.statusUnavailable',
        'Status unavailable'
      )
  }
}

function getStatusDescription(status: TaskSourceStatus, t: Translate): string {
  if (status === 'unavailable') {
    return t(
      'auto.components.settings.TasksPane.connectionCheckUnavailable',
      "Orca couldn't check this connection. Try again, or open Integrations for setup details."
    )
  }
  if (status === 'connect-required') {
    return t(
      'auto.components.settings.TasksPane.connectCodeHostDescription',
      'Install and authenticate the CLI under Integrations so Orca can load issues.'
    )
  }
  return t(
    'auto.components.settings.TasksPane.githubDescription',
    'Browse GitHub issues and start workspaces from them.'
  )
}

export function TasksPane(): React.JSX.Element {
  const t = useTranslate()
  const status = useGitHubTaskSourceStatus()
  useIntegrationProviderStatusRefresh()

  const openIntegrations = (): void => {
    appStoreActions.openSettingsPage()
    appStoreActions.openSettingsTarget({ pane: 'integrations', repoId: null })
  }
  const retryConnection = (): void => {
    void appStoreActions.refreshPreflightStatus({ force: true, wakeWslDistro: true })
  }

  return (
    <SettingsGroup>
      <SearchableSetting
        title={t('auto.components.settings.TasksPane.30255b39dc', 'Task providers')}
        description={t(
          'auto.components.settings.TasksPane.githubDescription',
          'Browse GitHub issues and start workspaces from them.'
        )}
        keywords={getTasksPaneSearchKeywords()}
        className="flex flex-wrap items-start gap-3 py-3.5"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border/60 bg-muted/40 text-muted-foreground">
          <Github className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 grow basis-40 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-semibold text-foreground">
              {t('auto.components.settings.TasksPane.e14063e727', 'GitHub')}
            </p>
            <IntegrationStatusPill tone={STATUS_TONE[status]}>
              {getStatusLabel(status, t)}
            </IntegrationStatusPill>
          </div>
          <p className="text-xs text-muted-foreground">{getStatusDescription(status, t)}</p>
        </div>
        <Button
          type="button"
          size="sm"
          variant={status === 'connect-required' ? 'default' : 'outline'}
          className="ml-auto shrink-0"
          onClick={status === 'unavailable' ? retryConnection : openIntegrations}
        >
          {status === 'unavailable'
            ? t('auto.components.settings.TasksPane.retryConnection', 'Try again')
            : status === 'connect-required'
              ? t('auto.components.settings.TasksPane.connectInIntegrations', 'Open Integrations')
              : t('auto.components.settings.TasksPane.openIntegrations', 'Integrations')}
        </Button>
      </SearchableSetting>
    </SettingsGroup>
  )
}
