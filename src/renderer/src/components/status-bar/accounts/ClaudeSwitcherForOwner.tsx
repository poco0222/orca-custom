import { runWithFinally } from '@/lib/run-with-finally'
import { useClaudeSwitcherState } from './use-claude-switcher-state'
import type { ClaudeSwitcherMenuProps } from './ClaudeSwitcherMenu'
import type { ChatAccountAction } from './ProviderAccountChatButton'
import type { OwnerUsageRateLimits } from '../usage/use-owner-usage-rate-limits'
import { useProviderAccountList } from './use-provider-account-list'
import { providerChatAccountControl } from './ProviderAccountChatButton'
import React, { useCallback, useState } from 'react'
import type { AccountOwner } from '@/runtime/provider-accounts/ownership/wsl-host-account-owner'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import { emptyClaudeAccountsState } from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import {
  claudeRemoteWslDefaultUnavailableMessage,
  selectClaudeProviderAccount
} from '@/runtime/provider-accounts/observations/runtime-provider-account-selection'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import {
  getWindowsTerminalCapabilityOwnerKey,
  useWindowsTerminalCapabilities
} from '@/runtime/hosts/capabilities/windows-terminal-capabilities'
import {
  claudeRowUsageId,
  getStatusBarPreferredWslDistro,
  shouldIncludeSettingsWslRuntime,
  toCodexStatusRuntimeTarget,
  type ClaudeStatusSwitchGroup,
  type CodexStatusRuntimeTarget
} from './status-bar-runtime-targets'
import {
  buildClaudeStatusSwitchGroups,
  getClaudeStatusRuntimeKey,
  signedInClaudeAccountCount,
  getClaudeStatusActiveId,
  normalizeClaudeStatusRuntimeTarget,
  resolveClaudeStatusAccountState
} from './status-bar-claude-accounts'
import { handleRunningClaudeSessionsAfterSwitch } from '@/lib/provider-accounts/claude-account-switch-sessions'
import { AccountRuntimeToggle } from '../composition/StatusBarAccountControls'
import { claudeReadingSlot } from './AccountUsageGauge'
import { readingForAccount, selectedAccountReading } from './account-reading-ownership'
import { AccountSwitchSection, AccountSwitchSignedOutHeading } from './AccountSwitchList'
import {
  ClaudeAccountComparison,
  ClaudeAccountSwitchRow,
  claudeAccountRowKey,
  type ClaudeAccountRow
} from './claude-account-row-views'
import { ProviderDetailsMenu } from '../usage/ProviderDetailsMenu'
import { claudeSwitcherScope } from './claude-switcher-scope'
import { getOwnerAccountRows } from './owner-account-rows'
import {
  claudeAccountCardSignIn,
  toastClaudeSwitchFailure,
  useClaudeAccountSignIn,
  useOpenClaudeAccountSettings
} from './claude-account-card-sign-in'
import { useClaudeResetSlots } from './claude-reset-slots'
import { appStoreActions } from '@/store/actions'
import { useLocalClaudeRoster } from '@/runtime/provider-accounts/observations/isolated-claude-usage'

const EMPTY_CLAUDE_ACCOUNTS = emptyClaudeAccountsState()

export function ClaudeSwitcherForOwner({
  claude,
  iconOnly,
  asSubmenu = false,
  triggerContent,
  renderTriggerContent,
  trigger,
  chatAction,
  ownerUsage,
  owner
}: Omit<ClaudeSwitcherMenuProps, 'chatAction' | 'ownerUsage'> & {
  chatAction?: ChatAccountAction
  /** Rows, roster and readings all come from this owner's observation. */
  ownerUsage: OwnerUsageRateLimits
  owner: AccountOwner
}): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  // The status bar's button is always mounted, so it reads the roster and host only once opened.
  const reads = open || trigger === undefined
  const lastRoster = useLocalClaudeRoster()
  const [isSwitching, setIsSwitching] = useState(false)
  const fetchSettings = appStoreActions.fetchSettings
  const recordFeatureInteraction = appStoreActions.recordFeatureInteraction
  const refreshClaudeRateLimitsForTarget = appStoreActions.refreshClaudeRateLimitsForTarget
  const fetchInactiveClaudeAccountUsage = appStoreActions.fetchInactiveClaudeAccountUsage
  const { runtimeTarget, wslHostDistro, chatOnHost } = claudeSwitcherScope(chatAction, owner)
  const openAccountSettings = useOpenClaudeAccountSettings(runtimeTarget, Boolean(chatAction))
  const activeRuntimeEnvironmentId = runtimeTargetEnvironmentId(runtimeTarget)
  const hasActiveRuntimeEnvironment = activeRuntimeEnvironmentId !== null
  const { settings, ownHostName, accountSettings, claudeAccountSyncKey } = useClaudeSwitcherState(
    chatAction,
    activeRuntimeEnvironmentId
  )
  const providerAccountHostLabel = hasActiveRuntimeEnvironment
    ? (ownHostName ?? t('auto.components.status.bar.StatusBar.remoteServerLabel', 'Remote server'))
    : undefined
  const windowsTerminalCapabilities = useWindowsTerminalCapabilities(
    reads && (navigator.userAgent.includes('Windows') || hasActiveRuntimeEnvironment),
    false,
    getWindowsTerminalCapabilityOwnerKey(activeRuntimeEnvironmentId),
    runtimeTarget
  )
  const { accounts, setAccounts, accountsLoaded, loadAccounts, mountedRef } =
    useProviderAccountList(
      'claude',
      runtimeTarget,
      claudeAccountSyncKey,
      (hasActiveRuntimeEnvironment ? null : lastRoster) ?? EMPTY_CLAUDE_ACCOUNTS,
      reads && (!ownerUsage.remoteOwner || wslHostDistro !== null)
    )
  const { signingInId, handleSignIn } = useClaudeAccountSignIn(loadAccounts, mountedRef)
  const {
    roster,
    rosterKnown,
    inactiveAccounts: inactiveClaudeAccounts,
    usageTarget
  } = getOwnerAccountRows('claude', ownerUsage, accounts, EMPTY_CLAUDE_ACCOUNTS)
  const claudeTarget = wslHostDistro
    ? { runtime: 'wsl' as const, wslDistro: wslHostDistro }
    : usageTarget
  // Why: a chat's local list loads on its own; a remote roster rides the owner's stream.
  const rosterLoaded = ownerUsage.remoteOwner && !wslHostDistro ? rosterKnown : accountsLoaded
  const accountState = resolveClaudeStatusAccountState(
    accountSettings,
    roster,
    activeRuntimeEnvironmentId
  )
  const isolated = accountState.accounts.some((a) => a.id === 'orca-custom-work')
  const nativeChatPreview = chatAction !== undefined

  const handleOpenChange = useCallback(
    (nextOpen: boolean): void => {
      setOpen(nextOpen)
      if (nextOpen) {
        if (!hasActiveRuntimeEnvironment) {
          void fetchInactiveClaudeAccountUsage(nativeChatPreview)
        }
        // Why reload: the login each account folder holds changes without a settings change.
        void loadAccounts().catch((error) => {
          console.error('Failed to load Claude accounts for status bar:', error)
        })
      }
    },
    [fetchInactiveClaudeAccountUsage, hasActiveRuntimeEnvironment, loadAccounts, nativeChatPreview]
  )

  const handleSelectAccount = async (
    accountId: string | null,
    target: CodexStatusRuntimeTarget
  ): Promise<void> => {
    if (isSwitching) {
      return
    }
    const previousActiveAccountId = getClaudeStatusActiveId(accountState, target)
    setIsSwitching(true)
    await runWithFinally(
      async () => {
        try {
          if (chatAction && !(await chatAction.canSwitch())) {
            toast.error(
              t(
                'components.native-chat.usageLimitActions.accountUnavailable',
                'This chat cannot move to another account. Hand it off to another agent instead.'
              )
            )
            return
          }
          const { runningSessions, ...next } = await selectClaudeProviderAccount(runtimeTarget, {
            accountId,
            runtime: target.runtime,
            wslDistro: target.wslDistro
          })
          recordFeatureInteraction('claude-account-switching')
          if (mountedRef.current) {
            setAccounts(next)
          }
          // Why: remote selections live on the server; local GlobalSettings are untouched, so refetching is pure churn.
          if (!hasActiveRuntimeEnvironment) {
            await fetchSettings()
          }
          const nextActiveAccountId = getClaudeStatusActiveId(next, target)
          if (
            !isolated &&
            (runningSessions || (!chatAction && previousActiveAccountId !== nextActiveAccountId))
          ) {
            void handleRunningClaudeSessionsAfterSwitch({
              owner: runtimeTarget,
              target,
              before: { state: accountState, accountId: previousActiveAccountId ?? null },
              after: { state: next, accountId: nextActiveAccountId ?? null },
              ...(runningSessions ? { hostMove: runningSessions } : {})
            })
          }
        } catch (error) {
          console.error('Failed to switch Claude account from status bar:', error)
          // Why Settings for a server: hidden sign-in runs on this device; the server's login prompt lives there.
          toastClaudeSwitchFailure(error, () =>
            hasActiveRuntimeEnvironment || !accountId
              ? openAccountSettings()
              : void handleSignIn(accountId)
          )
        }
      },
      () => {
        if (mountedRef.current) {
          setIsSwitching(false)
        }
      }
    )
  }

  const handleSelectRuntime = async (group: ClaudeStatusSwitchGroup): Promise<void> => {
    const currentKey = getClaudeStatusRuntimeKey(
      normalizeClaudeStatusRuntimeTarget(accountState, toCodexStatusRuntimeTarget(claudeTarget))
    )
    if (hasActiveRuntimeEnvironment || wslHostDistro !== null || group.key === currentKey) {
      return
    }
    try {
      await refreshClaudeRateLimitsForTarget(group.runtimeTarget)
    } catch (error) {
      console.error('Failed to switch Claude usage runtime:', error)
    }
  }

  const selectedRuntimeKey = getClaudeStatusRuntimeKey(
    normalizeClaudeStatusRuntimeTarget(accountState, toCodexStatusRuntimeTarget(claudeTarget))
  )
  // A focused WSL host's accounts are this desktop's for its distro, so that group always shows.
  const fallbackWslDistro =
    wslHostDistro ??
    getStatusBarPreferredWslDistro(settings, windowsTerminalCapabilities.wslDistros)
  const switchGroups = buildClaudeStatusSwitchGroups(
    accountState,
    toCodexStatusRuntimeTarget(claudeTarget),
    {
      fallbackWslDistro,
      includeFallbackWsl:
        wslHostDistro !== null ||
        (!hasActiveRuntimeEnvironment && shouldIncludeSettingsWslRuntime(settings)),
      hostLabel: providerAccountHostLabel
    }
  )
  const selectedGroup = chatOnHost
    ? switchGroups.find((group) => group.runtimeTarget.runtime === 'host')
    : (switchGroups.find((group) => group.key === selectedRuntimeKey) ?? switchGroups[0])
  const activeTarget = selectedGroup?.targets.find((target) => target.active)
  const panelShowsActiveAccount = !chatAction || !hasActiveRuntimeEnvironment
  const resetSlots = useClaudeResetSlots({
    claude,
    hostEnvironmentId: activeRuntimeEnvironmentId,
    hostSnapshot: hasActiveRuntimeEnvironment ? ownerUsage.accounts : null,
    hostLabel: providerAccountHostLabel,
    menuOpen: open,
    asSubmenu,
    disabled: Boolean(chatAction) || isolated,
    isWsl: wslHostDistro !== null || selectedGroup?.runtimeTarget.runtime === 'wsl',
    needsSignIn: Boolean(activeTarget?.needsSignIn),
    activeAccountLabel: rosterKnown ? activeTarget?.label : undefined,
    resolveHostAccountLabel: (id) =>
      selectedGroup?.targets.find((target) => target.id === id)?.label
  })

  const accountControl = providerChatAccountControl(
    'claude',
    chatAction,
    rosterLoaded,
    signedInClaudeAccountCount(roster),
    isSwitching
  )
  if (chatAction && (isolated || ownerUsage.remoteUnreachable)) {
    return null
  }
  if (accountControl?.add) {
    return runtimeTarget.kind === 'local' ? accountControl.button : null
  }

  const rows = (selectedGroup?.targets ?? []).map((target) => ({
    // Why: accounts.selectClaude takes no runtime, so clearing a remote WSL slot would clear the host's.
    target:
      hasActiveRuntimeEnvironment && target.id === null && target.runtimeTarget.runtime === 'wsl'
        ? { ...target, disabled: true, detail: claudeRemoteWslDefaultUnavailableMessage() }
        : target,
    inactiveUsage: inactiveClaudeAccounts.find((a) => a.accountId === claudeRowUsageId(target)),
    // Why local only: the hidden sign-in runs on this device, not a remote server.
    signInId: target.needsSignIn && !hasActiveRuntimeEnvironment ? target.id : null
  }))
  const signedOutRows = rows.filter((row) => row.target.needsSignIn && !row.target.usableAccountId)
  const signedOutRowSet = new Set(signedOutRows)
  // Why: `claude` and the rows come from the same owner snapshot, so its active row is the reading's account.
  // Why owner's: isolated mode keeps NY in it while the bar's `claude` may be Work's reading.
  const live = chatAction ? null : isolated ? ownerUsage.rateLimits.claude : claude
  const selectedUsage = rows.find((r) => r.target.active)?.inactiveUsage?.rateLimits ?? null
  // The chat popover picks an account for one chat, so it keeps its plain list.
  const compares = !chatAction && rosterKnown && rows.length > 1
  const activeSlot = activeTarget && !chatAction ? claudeReadingSlot(activeTarget) : null
  const accountStatus =
    claudeAccountCardSignIn({
      claude: activeSlot ? readingForAccount(claude, activeSlot) : claude,
      target: panelShowsActiveAccount && !isolated ? activeTarget : undefined,
      signingInId,
      disabled: isSwitching,
      onSignIn: (accountId) => {
        // Why: the hidden sign-in runs on this device; a server's login runs from its Settings section.
        if (hasActiveRuntimeEnvironment) {
          setOpen(false)
          openAccountSettings()
        } else {
          void handleSignIn(accountId)
        }
      }
    }) ??
    (activeTarget?.needsSignIn ? (
      <div role="status" className="font-medium">
        {t('auto.components.status.bar.StatusBar.signedOutAccounts', 'Signed out')}
      </div>
    ) : undefined)
  const rowContext = {
    isolated,
    remote: hasActiveRuntimeEnvironment,
    isSwitching,
    signingInId,
    live,
    onSignIn: (accountId: string) => void handleSignIn(accountId),
    onSelect: (target: ClaudeAccountRow['target']) =>
      void handleSelectAccount(target.id, target.runtimeTarget)
  }
  const renderRow = (row: ClaudeAccountRow): React.JSX.Element => (
    <ClaudeAccountSwitchRow key={claudeAccountRowKey(row.target)} row={row} {...rowContext} />
  )
  const selectedReading = isolated && activeTarget?.id ? selectedUsage : claude

  return (
    <ProviderDetailsMenu
      provider={
        compares
          ? (selectedReading ?? claude)
          : selectedReading && activeSlot
            ? selectedAccountReading(selectedReading, activeSlot, selectedUsage)
            : selectedReading
      }
      comparison={
        compares ? (
          <ClaudeAccountComparison
            {...rowContext}
            rows={[...rows.filter((row) => !signedOutRowSet.has(row)), ...signedOutRows]}
            accountStatus={accountStatus}
            // Resets are the reading account's, so another account's row never offers them.
            footer={
              activeSlot && readingForAccount(claude, activeSlot)
                ? resetSlots.panelFooter
                : undefined
            }
          />
        ) : undefined
      }
      iconOnly={iconOnly}
      asSubmenu={asSubmenu}
      triggerContent={
        renderTriggerContent ? renderTriggerContent(resetSlots.rowAction) : triggerContent
      }
      dialog={resetSlots.dialog}
      panelFooter={resetSlots.panelFooter}
      trigger={accountControl?.button ?? trigger}
      ariaLabel={t(
        'auto.components.status.bar.StatusBar.3dd7ddfae1',
        'Open Claude details and account switcher'
      )}
      variant="account"
      accountStatus={accountStatus}
      accountLabel={panelShowsActiveAccount && rosterKnown ? activeTarget?.label : undefined}
      topContent={
        // Why: runtime selection refreshes this desktop's own usage, so a remote owner has none here.
        chatAction || hasActiveRuntimeEnvironment || wslHostDistro !== null ? undefined : (
          <AccountRuntimeToggle
            groups={switchGroups}
            value={selectedGroup?.key ?? selectedRuntimeKey}
            onChange={(group) => void handleSelectRuntime(group)}
            ariaLabel={t('auto.components.status.bar.StatusBar.11e2354daf', 'Claude usage runtime')}
          />
        )
      }
      open={open}
      onOpenChange={handleOpenChange}
    >
      {/* Why: until the host lists its accounts, the empty roster's only row would claim "System default". */}
      {rosterKnown ? (
        <AccountSwitchSection
          heading={t('auto.components.status.bar.AccountSwitchList.accounts', 'Accounts')}
          targets={selectedGroup?.targets ?? []}
          panelShowsActiveAccount={panelShowsActiveAccount}
          compared={compares}
          onOpenSettings={openAccountSettings}
        >
          {compares ? null : rows.filter((row) => !signedOutRowSet.has(row)).map(renderRow)}
          {!compares && signedOutRows.length > 0 ? (
            <>
              <AccountSwitchSignedOutHeading />
              {signedOutRows.map(renderRow)}
            </>
          ) : null}
        </AccountSwitchSection>
      ) : null}
    </ProviderDetailsMenu>
  )
}
