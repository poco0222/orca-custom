import React, { useCallback, useState } from 'react'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { runWithFinally } from '@/lib/run-with-finally'
import {
  handleRunningAntigravityTerminalsAfterSelect,
  readAntigravityRunningSessionsPolicy
} from '@/lib/provider-accounts/antigravity-account-switch-sessions'
import {
  announceAntigravityAccountSwitch,
  announceAntigravityAccountSwitchFailure
} from '@/lib/provider-accounts/antigravity-account-switch-toasts'
import { selectAntigravityAccount } from '@/runtime/provider-accounts/sign-in/runtime-antigravity-accounts-client'
import { useAgyAccountList } from '@/runtime/provider-accounts/sign-in/agy-account-list-store'
import type { AccountOwner } from '@/runtime/provider-accounts/ownership/wsl-host-account-owner'
import { ACCOUNTS_SECTION_IDS } from '../../settings/accounts/accounts-search'
import { useOnLaterChange } from '../../settings/accounts/providers/use-on-later-change'
import type {
  AntigravityAccountState,
  AntigravityAccountTarget
} from '../../../../../shared/agent-accounts/antigravity/antigravity-account-types'
import {
  getOptionalEmailAccountInlineLabel,
  getOptionalEmailAccountPrimaryLabel
} from '../../../../../shared/agent-accounts/managed-account-display-names'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { getProviderDisplayName } from '../../../../../shared/agent-usage/display/usage-provider-windows'
import { formatResetCreditExpiry } from '../usage/provider-usage-panel'
import { ProviderDetailsMenu } from '../usage/ProviderDetailsMenu'
import type { OwnerUsageRateLimits } from '../usage/use-owner-usage-rate-limits'
import { AccountSwitchSection } from './AccountSwitchList'
import { antigravityChatBillingSource } from '@/components/provider-accounts/antigravity-chat-billing-words'
import {
  AccountUsageComparison,
  selectedAccountStatus,
  type ComparedAccount
} from './AccountUsageComparison'
import { liveOrCachedReading } from './account-reading-ownership'
import { AntigravityUnreadUsage, antigravityUnreadStatusResolver } from './AntigravityUnreadUsage'
import { CodexResetCredits } from './CodexResetCredits'
import { getAccountOwnerKey } from './owner-account-rows'
import { appStoreActions } from '@/store/actions'

const noop = (): void => {}

type AntigravitySwitcherProps = {
  antigravity: ProviderRateLimits
  ownerUsage: OwnerUsageRateLimits
  asSubmenu?: boolean
  triggerContent?: React.ReactNode
  /** The status bar's own button for this provider. */
  trigger?: React.ReactElement
}

type AntigravitySwitcherRow = {
  id: string
  email: string | null | undefined
  label: string
  inlineLabel: string
  detail?: string
  active: boolean
  /** True when agy already holds this account and launches keep it, so clicking is a no-op. */
  current: boolean
  cachedUsage: ProviderRateLimits | null
}

function resolveAntigravityTarget(
  owner: AccountOwner,
  ownerUsage: OwnerUsageRateLimits
): AntigravityAccountTarget {
  if (owner.wslHostDistro !== null) {
    return { runtime: 'wsl', wslDistro: owner.wslHostDistro }
  }
  const usageTarget = ownerUsage.rateLimits.antigravityTarget
  if (usageTarget?.runtime === 'wsl') {
    return { runtime: 'wsl', wslDistro: usageTarget.wslDistro ?? null }
  }
  return { runtime: 'host' }
}

/** What saved-account rows say when agy's live login drifted from Orca's selection. */
function antigravityDriftNotes(state: AntigravityAccountState | null): {
  launchesUse: string | null
  changed: boolean
} {
  if (!state) {
    return { launchesUse: null, changed: false }
  }
  const unread = state.currentAccount?.unread === true
  const moved =
    !unread && state.selectedAccountId !== null && state.activeAccountId !== state.selectedAccountId
  const launchesUse =
    moved &&
    state.restoresSelectionAtLaunch === true &&
    state.activeAccountId !== null &&
    state.accounts.some((account) => account.id === state.selectedAccountId)
      ? state.selectedAccountId
      : null
  const changed = moved && (!state.currentAccount || state.activeAccountId === null)
  return { launchesUse, changed }
}

export function AntigravitySwitcherMenu(props: AntigravitySwitcherProps): React.JSX.Element {
  const t = useTranslate()
  const owner = props.ownerUsage.owner
  if (!owner) {
    return (
      <ProviderDetailsMenu
        provider={props.antigravity}
        asSubmenu={props.asSubmenu}
        triggerContent={props.triggerContent}
        trigger={props.trigger}
        ariaLabel={t(
          'accounts.antigravity.openSwitcherAria',
          'Open Antigravity details and account switcher'
        )}
      />
    )
  }
  const runtimeTarget = resolveAntigravityTarget(owner, props.ownerUsage)
  const targetKey = `${runtimeTarget.runtime}:${runtimeTarget.wslDistro ?? ''}`
  return (
    <AntigravitySwitcherForOwner
      {...props}
      owner={owner}
      runtimeTarget={runtimeTarget}
      key={`${getAccountOwnerKey(owner)}:${targetKey}`}
    />
  )
}

function AntigravitySwitcherForOwner({
  antigravity,
  ownerUsage,
  asSubmenu = false,
  triggerContent,
  trigger,
  owner,
  runtimeTarget
}: AntigravitySwitcherProps & {
  owner: AccountOwner
  runtimeTarget: AntigravityAccountTarget
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const [isSwitching, setIsSwitching] = useState(false)
  const openSettingsTarget = appStoreActions.openSettingsTarget
  const openSettingsPage = appStoreActions.openSettingsPage
  const fetchInactiveAntigravityAccountUsage = appStoreActions.fetchInactiveAntigravityAccountUsage

  const targetRuntime = runtimeTarget.runtime
  const streamAccounts = antigravity.usageMetadata?.unverifiableOwner
    ? []
    : (ownerUsage.rateLimits.antigravityAccounts ?? [])
  const cachedById = new Map(streamAccounts.map((account) => [account.accountId, account]))
  const streamActiveId = streamAccounts.find((account) => account.active)?.accountId ?? null
  const streamSelectedId = streamAccounts.find((account) => account.selected)?.accountId ?? null
  const liveAccountId = antigravity.usageMetadata?.account?.id ?? null

  const { state, activeAccountId, selectedAccountId, refresh, apply, captureSequence } =
    useAgyAccountList(owner.target, runtimeTarget, {
      follow: open,
      fallback: {
        liveAccountId,
        activeAccountId: streamActiveId,
        selectedAccountId: streamSelectedId
      }
    })

  // If the usage stream reports a new active account while open (e.g. WSL or remote client switch),
  // re-list once instead of overriding store state with a potentially stale stream id.
  useOnLaterChange(open ? streamActiveId : null, () => void refresh({ fresh: true, quiet: true }))

  const handleOpenChange = useCallback(
    (nextOpen: boolean): void => {
      setOpen(nextOpen)
      if (nextOpen && owner.target.kind === 'local' && targetRuntime === 'host') {
        void fetchInactiveAntigravityAccountUsage()
      }
    },
    [fetchInactiveAntigravityAccountUsage, owner.target.kind, targetRuntime]
  )

  const openAccountSettings = useCallback((): void => {
    setOpen(false)
    openSettingsTarget({
      pane: 'accounts',
      repoId: null,
      sectionId: ACCOUNTS_SECTION_IDS.antigravity,
      hostScope: owner.target
    })
    openSettingsPage()
  }, [openSettingsPage, openSettingsTarget, owner.target])

  const handleSelectAccount = async (accountId: string): Promise<void> => {
    if (isSwitching) {
      return
    }
    setIsSwitching(true)
    await runWithFinally(
      async () => {
        try {
          const previous = state
          const startedAt = captureSequence()
          const next = await selectAntigravityAccount(
            owner.target,
            runtimeTarget,
            accountId,
            readAntigravityRunningSessionsPolicy()
          )
          apply(next, startedAt)
          if (
            handleRunningAntigravityTerminalsAfterSelect({
              owner: owner.target,
              target: runtimeTarget,
              previous,
              next,
              accountId
            }) !== 'handled'
          ) {
            announceAntigravityAccountSwitch(next, accountId, runtimeTarget.runtime === 'host')
          }
        } catch (cause) {
          console.error('Failed to switch Antigravity account from status bar:', cause)
          announceAntigravityAccountSwitchFailure(cause)
          void refresh({ fresh: true, quiet: true })
        }
      },
      () => {
        setIsSwitching(false)
      }
    )
  }

  const unreadStatusFor = antigravityUnreadStatusResolver(
    antigravity.usageMetadata?.unverifiableOwner
      ? undefined
      : ownerUsage.rateLimits.inactiveAntigravityReads
  )
  const { launchesUse, changed } = antigravityDriftNotes(state)

  const sourceAccounts = state
    ? state.accounts.map((account) => ({
        id: account.id,
        email: account.email,
        displayName: account.displayName
      }))
    : streamAccounts.map((account) => ({
        id: account.accountId,
        email: account.email,
        displayName: account.displayName
      }))

  const savedLabel = t('accounts.antigravity.saved', 'Saved Google account')
  const rows: AntigravitySwitcherRow[] = sourceAccounts.map((account) => {
    const active = activeAccountId === account.id
    const current = active && (selectedAccountId === null || selectedAccountId === account.id)
    const cached = cachedById.get(account.id)?.rateLimits ?? null
    const cachedAccountId = cached?.usageMetadata?.account?.id
    const cachedUsage = cachedAccountId && cachedAccountId !== account.id ? null : cached
    const label = getOptionalEmailAccountPrimaryLabel(account, savedLabel)
    const inlineLabel = getOptionalEmailAccountInlineLabel(account, savedLabel)
    const namedEmail = account.email && label !== account.email ? account.email : null
    const statusDetail =
      account.id === launchesUse
        ? t('accounts.antigravity.launchesUse', 'New agy launches use this account')
        : launchesUse && active
          ? t('accounts.antigravity.loginNow', "agy's login right now")
          : null
    const detail = [namedEmail, statusDetail].filter(Boolean).join(' · ') || undefined
    return {
      id: account.id,
      email: account.email,
      label,
      inlineLabel,
      detail,
      active,
      current,
      cachedUsage
    }
  })

  const liveReadingRow = liveAccountId ? rows.find((row) => row.id === liveAccountId) : undefined
  const activeRow = rows.find((row) => row.active)
  const accountLabel =
    antigravityChatBillingSource(antigravity.usageMetadata?.chatBilledMethod, t)?.name ??
    liveReadingRow?.inlineLabel ??
    antigravity.usageMetadata?.account?.email ??
    activeRow?.inlineLabel ??
    state?.currentAccount?.email ??
    undefined

  const resetCreditCount = antigravity.rateLimitResetCredits?.availableCount ?? 0
  const resetCreditsFooter =
    resetCreditCount > 0 ? (
      <CodexResetCredits
        unsupportedRuntime="antigravity"
        resetCreditCount={resetCreditCount}
        resetCreditExpiry={formatResetCreditExpiry(
          antigravity.rateLimitResetCredits?.nextExpiresAt,
          resetCreditCount,
          t
        )}
        canRedeemReset={false}
        isRedeemingReset={false}
        onReset={noop}
      />
    ) : null

  const liveEmail = antigravity.usageMetadata?.account?.email?.toLowerCase()
  // Why: an unnamed reading is agy's current login; a named one never stands in for another account.
  const ownsLiveReading = (row: AntigravitySwitcherRow): boolean =>
    row.active &&
    (liveAccountId !== null
      ? liveAccountId === row.id
      : !liveEmail || row.email?.toLowerCase() === liveEmail)
  const changedNote = changed ? (
    <p className="text-[11px] text-muted-foreground">
      {t(
        'accounts.antigravity.changed',
        'The native account changed. Select a saved account again before launching agy.'
      )}
    </p>
  ) : null
  const compareRow = (row: AntigravitySwitcherRow): ComparedAccount => {
    const live = ownsLiveReading(row)
    // Chats billing Google Cloud leave the live reading without windows; the account keeps its own.
    const limits =
      live && !(antigravity.usageMetadata?.chatBilledMethod && row.cachedUsage)
        ? liveOrCachedReading(antigravity, row.cachedUsage)
        : (row.cachedUsage ?? (liveAccountId === row.id ? antigravity : null))
    const unread = limits ? null : unreadStatusFor(row.id)
    return {
      key: row.id,
      label: row.label,
      detail: row.detail,
      active: row.active,
      limits,
      isFetching: live && antigravity.status === 'fetching',
      status: live ? selectedAccountStatus(antigravity) : null,
      emptyLabel: limits ? null : unread === null ? (
        t('auto.components.status.bar.UsageRosterPanel.noUsageData', 'No usage data')
      ) : (
        <span className="inline-flex">
          <AntigravityUnreadUsage status={unread} />
        </span>
      ),
      footer: live || limits === antigravity ? resetCreditsFooter : undefined,
      switchDisabled: isSwitching,
      onSwitch: row.current ? undefined : () => void handleSelectAccount(row.id)
    }
  }
  const compared = rows.map(compareRow)
  if (rows.length > 0 && !liveReadingRow && !activeRow) {
    // agy can hold a login Orca never saved; its reading keeps a row of its own.
    compared.unshift({
      key: 'live',
      label: accountLabel ?? getProviderDisplayName('antigravity'),
      active: true,
      limits: antigravity,
      isFetching: antigravity.status === 'fetching',
      status: selectedAccountStatus(antigravity),
      footer: resetCreditsFooter
    })
  }
  // A lone account that agy drifted off still needs its Switch button.
  const compares = compared.length > 1 || rows.some((row) => !row.current)

  return (
    <ProviderDetailsMenu
      provider={antigravity}
      asSubmenu={asSubmenu}
      triggerContent={triggerContent}
      trigger={trigger}
      ariaLabel={t(
        'accounts.antigravity.openSwitcherAria',
        'Open Antigravity details and account switcher'
      )}
      variant="account"
      accountLabel={accountLabel}
      panelFooter={
        changedNote || resetCreditsFooter ? (
          <div className="space-y-2">
            {resetCreditsFooter}
            {changedNote}
          </div>
        ) : undefined
      }
      comparison={
        compares ? (
          <div className="space-y-2">
            <AccountUsageComparison accounts={compared} />
            {changedNote}
          </div>
        ) : undefined
      }
      open={open}
      onOpenChange={handleOpenChange}
    >
      {rows.length > 0 ? (
        <AccountSwitchSection
          targets={rows}
          compared
          panelShowsActiveAccount={Boolean(accountLabel)}
          onOpenSettings={openAccountSettings}
        />
      ) : (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={openAccountSettings}>
            {t('auto.components.status.bar.StatusBar.75ded02687', 'Manage Accounts…')}
          </DropdownMenuItem>
        </>
      )}
    </ProviderDetailsMenu>
  )
}
