import { useState } from 'react'
import { Collapsible } from '../../ui/collapsible'
import { IntegrationRowOpen } from '../../integrations/presentation/integration-card-shell'
import { useSettingsTargetReveal } from '../section-layout/settings-target-highlight'
import { GiteaIntegrationCard } from '../../integrations/source-control/token-source-control-integration-cards'
import { GitHubIntegrationCard } from '../../integrations/source-control/cli-source-control-integration-cards'
import { IntegrationCardPresentationProvider } from '../../integrations/presentation/integration-card-presentation'
import { usePickedPreflightCardStatuses } from '../../integrations/source-control/source-control-preflight-card-status'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useIntegrationProviderStatusRefresh } from '../../../runtime/hosts/observations/use-integration-provider-status-refresh'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { INTEGRATION_SETTING_TARGET_IDS } from './integrations-search'
import { useTranslate } from '@/i18n/use-translate'
import type { SettingsHostScope } from '../host-scope/settings-host-scope'
import { SettingsHostBadge, settingsHostSentenceName } from '../host-scope/SettingsHostBadge'
import { useScopeServerName } from '../../provider-accounts/use-provider-host-scope'

function ProviderRow({
  id,
  expanded,
  setExpanded,
  children
}: {
  expanded: string | null
  setExpanded: (id: string | null) => void
  id: string
  children: React.ReactNode
}): React.JSX.Element {
  const reveal = useSettingsTargetReveal<HTMLDivElement>(() => setExpanded(id))
  const open = expanded === id
  return (
    <Collapsible
      ref={reveal}
      id={id}
      open={open}
      onOpenChange={(next) => setExpanded(next ? id : null)}
      className="scroll-mt-6 @container"
    >
      <IntegrationRowOpen value={open}>{children}</IntegrationRowOpen>
    </Collapsible>
  )
}

/** Names the picked server beside the Integrations page heading. */
export function IntegrationsHostBadge({
  hostScope
}: {
  hostScope: SettingsHostScope
}): React.JSX.Element | null {
  const t = useTranslate()
  const hostName = useScopeServerName(hostScope.target)
  if (hostScope.target.kind !== 'environment') {
    return null
  }
  return (
    <SettingsHostBadge
      hostName={hostName}
      lines={[
        t(
          'components.settings.integrations.hostBadgeShowing',
          'Showing integrations from {{value0}}.',
          { value0: settingsHostSentenceName(hostName, t) }
        ),
        // A web client has no sign-ins of its own to keep.
        ...(isWebClientLocation()
          ? []
          : [
              t(
                'components.settings.integrations.hostBadgeLocalUnchanged',
                'Sign-ins on this computer are unchanged.'
              )
            ])
      ]}
    />
  )
}

export function IntegrationsPane({
  hostScope
}: {
  /** The host the Settings Host menu names; the cards that follow it read and change that host. */
  hostScope: SettingsHostScope
}): React.JSX.Element {
  const [expanded, setExpanded] = useState<string | null>(null)
  const directory = { expanded, setExpanded }
  const reviewHostScope = isWebClientLocation() ? undefined : hostScope
  const usesStorePreflight = useIntegrationProviderStatusRefresh(reviewHostScope)
  const pickedPreflight = usePickedPreflightCardStatuses(
    usesStorePreflight ? undefined : reviewHostScope
  )
  const reviewCardProps = { hostScope: reviewHostScope, pickedPreflight }

  return (
    <IntegrationCardPresentationProvider value="setup-guide">
      <div className="space-y-10">
        <SettingsGroup>
          <ProviderRow {...directory} id={INTEGRATION_SETTING_TARGET_IDS.github}>
            <GitHubIntegrationCard {...reviewCardProps} />
          </ProviderRow>
          <ProviderRow {...directory} id={INTEGRATION_SETTING_TARGET_IDS.gitea}>
            <GiteaIntegrationCard {...reviewCardProps} />
          </ProviderRow>
        </SettingsGroup>
      </div>
    </IntegrationCardPresentationProvider>
  )
}
