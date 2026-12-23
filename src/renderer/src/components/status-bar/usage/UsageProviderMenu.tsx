import React, { useMemo } from 'react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  getProviderDisplayName,
  hasUsageData
} from '../../../../../shared/agent-usage/display/usage-provider-windows'
import { AntigravitySwitcherMenu } from '../accounts/AntigravitySwitcherMenu'
import { ClaudeSwitcherMenu } from '../accounts/ClaudeSwitcherMenu'
import { CodexSwitcherMenu } from '../accounts/CodexSwitcherMenu'
import { isOwnerNotSetUpPlaceholder } from './owner-usage-rate-limits'
import {
  ProviderDetailsMenu,
  ProviderPanelHostContext,
  UsageProviderRefreshContext,
  type UsageProviderRefresh
} from './ProviderDetailsMenu'
import type { OwnerUsageRateLimits } from './use-owner-usage-rate-limits'
import { getUsageRosterRowState } from './usage-roster-row-state'

type ProviderId = ProviderRateLimits['provider']

/** One provider's status bar button and the panel it opens; opening never changes the account. */
export function UsageProviderMenu({
  p,
  ownerUsage,
  hostLabel,
  actionsAvailable,
  refresh,
  canSignIn,
  onOpenAccounts,
  onPresenceChange,
  description,
  className,
  children
}: {
  p: ProviderRateLimits
  ownerUsage: OwnerUsageRateLimits
  hostLabel?: string
  /** False when this device cannot act on the owning host, which leaves a read-only panel. */
  actionsAvailable: boolean
  refresh: UsageProviderRefresh
  canSignIn: (provider: ProviderId) => boolean
  onOpenAccounts: (provider: ProviderId) => void
  onPresenceChange: (provider: ProviderId, present: boolean) => void
  /** What the button's reading says, for screen readers. */
  description?: string
  className?: string
  children: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const { provider } = p
  const panelHost = useMemo(
    () => ({
      hostLabel,
      onPresenceChange: (present: boolean) => onPresenceChange(provider, present)
    }),
    [hostLabel, onPresenceChange, provider]
  )
  const label = t(
    'auto.components.status.bar.UsageProviderMenu.open',
    'Open {{provider}} usage details',
    { provider: getProviderDisplayName(provider) }
  )
  const trigger = (
    <button
      type="button"
      data-usage-provider={provider}
      aria-label={label}
      aria-description={description}
      className={className}
    >
      {children}
    </button>
  )

  const menu = (): React.JSX.Element => {
    if (!isOwnerNotSetUpPlaceholder(p)) {
      if (provider === 'claude') {
        return <ClaudeSwitcherMenu claude={p} ownerUsage={ownerUsage} trigger={trigger} />
      }
      if (provider === 'codex') {
        return <CodexSwitcherMenu codex={p} ownerUsage={ownerUsage} trigger={trigger} />
      }
      if (provider === 'antigravity') {
        return <AntigravitySwitcherMenu antigravity={p} ownerUsage={ownerUsage} trigger={trigger} />
      }
    }
    const signIn =
      getUsageRosterRowState(p, hasUsageData(p), t).kind === 'sign-in' && canSignIn(provider)
    return (
      <ProviderDetailsMenu provider={p} trigger={trigger} ariaLabel={label}>
        {actionsAvailable ? (
          <DropdownMenuItem onSelect={() => onOpenAccounts(provider)}>
            {signIn
              ? t('auto.components.status.bar.StatusBar.c35af53b73', 'Sign in')
              : t('auto.components.status.bar.StatusBar.75ded02687', 'Manage Accounts…')}
          </DropdownMenuItem>
        ) : null}
      </ProviderDetailsMenu>
    )
  }

  return (
    <ProviderPanelHostContext.Provider value={panelHost}>
      <UsageProviderRefreshContext.Provider value={actionsAvailable ? refresh : null}>
        {menu()}
      </UsageProviderRefreshContext.Provider>
    </ProviderPanelHostContext.Provider>
  )
}
