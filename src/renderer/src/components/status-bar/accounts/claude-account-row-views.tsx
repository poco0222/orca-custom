import React from 'react'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { claudeInactiveUsageId } from '../../../../../shared/agent-accounts/claude/claude-system-default-usage'
import { InlineUsageSignInAction } from '../usage/InlineProviderUsage'
import { AccountSwitchRowItem } from './AccountSwitchRowItem'
import {
  AccountUsageComparison,
  selectedAccountStatus,
  type ComparedAccount
} from './AccountUsageComparison'
import {
  isClaudeAccountNotChecked,
  renderClaudeRowUsage,
  resolveClaudeRowReading
} from './AccountUsageGauge'
import type { ClaudeStatusSwitchGroup } from './status-bar-runtime-targets'

type ClaudeAccountTarget = ClaudeStatusSwitchGroup['targets'][number]
export type ClaudeAccountRow = {
  target: ClaudeAccountTarget
  inactiveUsage: Parameters<typeof renderClaudeRowUsage>[1]
  /** Set when a hidden sign-in on this device can repair the account. */
  signInId: string | null
}

type ClaudeAccountRowContext = {
  isolated: boolean
  remote: boolean
  isSwitching: boolean
  signingInId: string | null
  live: ProviderRateLimits | null
  onSignIn: (accountId: string) => void
  onSelect: (target: ClaudeAccountTarget) => void
}

const notCheckedLabel = (t: Translate): string =>
  t('auto.components.status.bar.tooltip.claude.waiting.label', 'Updates when Claude runs')

export const claudeAccountRowKey = ({ runtimeTarget, id }: ClaudeAccountTarget): string =>
  `${runtimeTarget.runtime}:${runtimeTarget.wslDistro ?? ''}:${id ?? 'system'}`

/** One Claude account as a row of the chat popover's plain list. */
export function ClaudeAccountSwitchRow({
  row: { target, inactiveUsage, signInId },
  isolated,
  remote,
  isSwitching,
  signingInId,
  live,
  onSignIn,
  onSelect
}: ClaudeAccountRowContext & { row: ClaudeAccountRow }): React.JSX.Element {
  const t = useTranslate()
  return (
    <AccountSwitchRowItem
      label={target.label}
      detail={target.detail ?? target.hint}
      active={target.active}
      aria-description={
        !signInId &&
        claudeInactiveUsageId(target) &&
        !remote &&
        !inactiveUsage?.isFetching &&
        inactiveUsage?.rateLimits &&
        isClaudeAccountNotChecked(inactiveUsage.rateLimits)
          ? notCheckedLabel(t)
          : undefined
      }
      disabled={
        isSwitching ||
        signingInId !== null ||
        target.active ||
        (signInId === null && target.disabled)
      }
      onSelect={(event) => {
        event.preventDefault()
        if (target.active) {
          return
        }
        if (signInId) {
          onSignIn(signInId)
        } else if (!target.active) {
          onSelect(target)
        }
      }}
      action={
        signInId ? (
          <InlineUsageSignInAction
            accountLabel={target.label}
            isSigningIn={signingInId === signInId}
            disabled={isSwitching || signingInId !== null}
            onSignIn={() => onSignIn(signInId)}
          />
        ) : undefined
      }
    >
      {target.needsSignIn && !target.usableAccountId
        ? null
        : renderClaudeRowUsage(target, inactiveUsage, live, remote, isolated)}
    </AccountSwitchRowItem>
  )
}

/** The Claude accounts as rows of the usage comparison. */
export function ClaudeAccountComparison({
  rows,
  isolated,
  remote,
  isSwitching,
  signingInId,
  live,
  accountStatus,
  footer,
  onSignIn,
  onSelect
}: ClaudeAccountRowContext & {
  rows: readonly ClaudeAccountRow[]
  accountStatus: React.ReactNode
  footer: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const compareRow = ({ target, inactiveUsage, signInId }: ClaudeAccountRow): ComparedAccount => {
    const signedOut = Boolean(target.needsSignIn && !target.usableAccountId)
    const reading = resolveClaudeRowReading(target, inactiveUsage, live, isolated)
    const limits = signedOut ? null : reading.limits
    const unavailable = t('auto.components.status.bar.tooltip.f8b8dbed85', 'Usage unavailable')
    const emptyLabel = signedOut
      ? target.hint
      : reading.isReading
        ? t('accounts.usageRead.reading', 'Reading usage…')
        : !limits
          ? // Why: an older host publishes no per-account readings, so "unavailable" could be false.
            remote && !target.active
            ? t('auto.components.status.bar.UsageRosterPanel.noUsageData', 'No usage data')
            : unavailable
          : isClaudeAccountNotChecked(limits)
            ? `${unavailable} · ${notCheckedLabel(t)}`
            : null
    const status = target.active ? (accountStatus ?? selectedAccountStatus(limits)) : null
    return {
      key: claudeAccountRowKey(target),
      label: target.label,
      detail: target.detail,
      active: target.active,
      limits,
      isFetching: reading.isFetching,
      emptyLabel: status ? null : emptyLabel,
      status,
      footer: target.active ? footer : undefined,
      action:
        signInId && !(target.active && accountStatus) ? (
          <InlineUsageSignInAction
            accountLabel={target.label}
            isSigningIn={signingInId === signInId}
            disabled={isSwitching || signingInId !== null}
            onSignIn={() => onSignIn(signInId)}
          />
        ) : undefined,
      switchDisabled: isSwitching || signingInId !== null || target.disabled,
      onSwitch: target.active || signInId ? undefined : () => onSelect(target)
    }
  }
  return <AccountUsageComparison accounts={rows.map(compareRow)} />
}
