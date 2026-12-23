import React from 'react'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { normalizeUsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import { normalizeStatusBarUsageMode } from '../../../../../shared/status-bar/status-bar-usage-mode'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import {
  getTightestUsageResetAt,
  getTightestUsageSection,
  getTopScopedSection,
  getUrgentScopedSection,
  usedSections
} from '../usage/usage-headline-sections'
import { formatResetsInCaption } from '../usage/usage-reset-caption'
import { useResetCountdownClock } from '../usage/useResetCountdownClock'
import { getUsageRosterRowState } from '../usage/usage-roster-row-state'
import { isClaudeUsageWaitingForClaude } from '../../../../../shared/agent-usage/status-copy/usage-error-copy'
import {
  formatBareUsagePercentage,
  formatScopedUsageTitle,
  formatUsagePercentageLabel
} from '../usage/usage-percentage-label'
import { getUsageHealthTone } from '../usage/usage-health-tone'
import { UsageBar, UsageValue } from '../usage/usage-meter'
import { formatSummaryPoolGroupLabel } from '../usage/usage-pool-label'
import { InlineUsageBars } from '../usage/InlineProviderUsage'
import { claudeInactiveUsageId } from '../../../../../shared/agent-accounts/claude/claude-system-default-usage'
import {
  liveOrCachedReading,
  readingForAccount,
  type AccountReadingSlot
} from './account-reading-ownership'
import type { ClaudeStatusSwitchTarget } from './status-bar-runtime-targets'

export function useNotCheckedDescription(): string {
  const t = useTranslate()
  return t('auto.components.status.bar.tooltip.claude.waiting.label', 'Updates when Claude runs')
}

/** Muted state for an account whose usage read is in flight. */
export function AccountUsageReading(): React.JSX.Element {
  const t = useTranslate()
  return (
    <span data-usage-reading className="flex justify-end text-[11px] text-muted-foreground">
      {t('accounts.usageRead.reading', 'Reading usage…')}
    </span>
  )
}

/** Muted state for an account whose read ended without a reading; the reason is a tooltip. */
export function AccountUsageUnavailable({ reason }: { reason?: string }): React.JSX.Element {
  const t = useTranslate()
  return (
    <span
      data-usage-unavailable
      title={reason ?? t('accounts.usageRead.failed', "Orca couldn't read this account's usage")}
      className="flex justify-end text-[11px] text-muted-foreground"
    >
      {t('auto.components.status.bar.tooltip.f8b8dbed85', 'Usage unavailable')}
    </span>
  )
}

/** Muted placeholder for a reading that says nothing about ordinary requests (Fable only). */
export function AccountUsageNotChecked(): React.JSX.Element {
  const t = useTranslate()
  const description = useNotCheckedDescription()
  return (
    <span
      data-usage-not-checked
      title={description}
      className="flex justify-end text-[11px] text-muted-foreground"
    >
      {t('auto.components.status.bar.UsageRosterPanel.notChecked', 'Not checked')}
    </span>
  )
}

/** True when a Claude account row has no reading yet and will get one the next time Claude runs. */
export function isClaudeAccountNotChecked(limits: ProviderRateLimits | null | undefined): boolean {
  if (!limits) {
    return true
  }
  return usedSections(limits).length === 0 && isClaudeUsageWaitingForClaude(limits)
}

/** One mini bar and value per account, or all windows in Detailed switcher rows. */
export function AccountUsageGauge({
  limits,
  isFetching,
  detailed = false
}: {
  limits: ProviderRateLimits
  isFetching: boolean
  /** Fixed-width switcher rows delegate to multi-window bars in Detailed mode; content-sized cards stay compact. */
  detailed?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const notCheckedDescription = useNotCheckedDescription()
  const display = normalizeUsagePercentageDisplay(useAppStoreKey('usagePercentageDisplay'))
  const usageMode = normalizeStatusBarUsageMode(useAppStoreKey('statusBarUsageMode'))
  // Keep Fable-only accounts on the unchecked fallback; Detailed rows expand only when primary windows exist.
  const hasPrimaryInlineWindows = Boolean(
    !limits.buckets?.length && (limits.session || limits.weekly || limits.monthly)
  )
  const showInlineBars = detailed && usageMode === 'verbose' && hasPrimaryInlineWindows
  const headline = showInlineBars ? null : getTightestUsageSection(limits, t)
  const resetAt = headline ? getTightestUsageResetAt(limits, headline, t) : null
  const now = useResetCountdownClock([resetAt])
  if (showInlineBars) {
    return <InlineUsageBars limits={limits} isFetching={isFetching} />
  }
  if (!headline) {
    if (usedSections(limits, t).length > 0) {
      // Why: Fable alone says nothing about ordinary requests, so the account reads as unchecked.
      return <AccountUsageNotChecked />
    }
    if (isClaudeAccountNotChecked(limits)) {
      return <AccountUsageUnavailable reason={notCheckedDescription} />
    }
    if (limits.status !== 'error') {
      return null
    }
    const state = getUsageRosterRowState(limits, false, t)
    return (
      <span className="flex justify-end text-3xs text-muted-foreground">
        {state.kind === 'sign-in'
          ? t('auto.components.status.bar.StatusBar.f19a63e7cd', 'Sign in to see usage')
          : state.statusLabel}
      </span>
    )
  }
  const poolLabel = formatSummaryPoolGroupLabel(limits, headline.window)
  const usageLabel = formatUsagePercentageLabel(headline.window.usedPercent, display, t)
  const resetCaption = formatResetsInCaption(resetAt, now, intlLocale, t)
  // Show Antigravity's other pool whenever either pool is near/at exhaustion so multi-account rows stay scannable.
  const secondary =
    limits.provider === 'antigravity'
      ? getUsageHealthTone(headline.window.usedPercent) === 'urgent'
        ? getTopScopedSection(limits, t)
        : getUrgentScopedSection(limits, t)
      : null
  const secondaryPoolLabel = secondary
    ? formatSummaryPoolGroupLabel(limits, secondary.window)
    : null
  const primaryAria = poolLabel ? `${poolLabel} ${usageLabel}` : usageLabel
  const ariaLabel = [
    primaryAria,
    secondary && secondaryPoolLabel
      ? `${secondaryPoolLabel} ${formatUsagePercentageLabel(secondary.window.usedPercent, display, t)}`
      : null,
    resetCaption
  ]
    .filter((part): part is string => Boolean(part))
    .join(' · ')
  return (
    <div
      role="img"
      aria-label={ariaLabel}
      className={`flex min-w-0 flex-col items-end ${isFetching ? 'animate-pulse motion-reduce:animate-none' : ''}`}
    >
      <div className="flex w-full min-w-0 items-center justify-end gap-2">
        {poolLabel ? (
          <span className="min-w-0 truncate text-2xs text-muted-foreground" title={poolLabel}>
            {poolLabel}
          </span>
        ) : null}
        {/* Why health: account rows only render inside a provider's details card. */}
        <UsageBar
          usedPercent={headline.window.usedPercent}
          display={display}
          tone="health"
          className="h-[5px] w-[30px] shrink-0"
        />
        <UsageValue
          usedPercent={headline.window.usedPercent}
          display={display}
          className="w-9 shrink-0 text-right text-xs font-medium"
        />
      </div>
      {secondary && secondaryPoolLabel ? (
        <span
          data-usage-secondary-pool
          title={formatScopedUsageTitle(limits, secondary, display, t)}
          className="max-w-full truncate text-3xs tabular-nums text-muted-foreground"
        >
          {`${secondaryPoolLabel} ${formatBareUsagePercentage(secondary.window.usedPercent, display, t)}`}
        </span>
      ) : null}
      {resetCaption ? (
        <span
          data-usage-reset-caption
          className="max-w-full truncate text-3xs tabular-nums text-muted-foreground"
        >
          {resetCaption}
        </span>
      ) : null}
    </div>
  )
}

export function claudeReadingSlot(target: ClaudeStatusSwitchTarget): AccountReadingSlot {
  return {
    accountIds: [target.id, target.usageAccountId, ...(target.runsOnSystemDefault ? [null] : [])],
    runtime: target.runtimeTarget.runtime,
    wslDistro: target.runtimeTarget.wslDistro
  }
}

type InactiveReading = { isFetching: boolean; rateLimits: ProviderRateLimits | null } | undefined

/** The one reading a Claude row may show: its own live reading, else its own cached one. */
export function resolveClaudeRowReading(
  target: ClaudeStatusSwitchTarget,
  inactive: InactiveReading,
  liveActive: ProviderRateLimits | null,
  isolated = false
): { limits: ProviderRateLimits | null; isFetching: boolean; isReading: boolean } {
  const slot = claudeReadingSlot(target)
  const live =
    (isolated ? target.id === null : target.active) && !target.needsSignIn
      ? readingForAccount(liveActive, slot)
      : null
  const limits = readingForAccount(inactive?.rateLimits, slot)
  if (live) {
    return {
      limits: liveOrCachedReading(live, limits),
      isFetching: live.status === 'fetching',
      isReading: false
    }
  }
  const isFetching = Boolean(inactive?.isFetching)
  // A lapsed-token reading says nothing new while a fresh read is in flight.
  const isReading = isFetching && (!limits || isClaudeAccountNotChecked(limits))
  return { limits, isFetching, isReading }
}

export function renderClaudeRowUsage(
  target: ClaudeStatusSwitchTarget,
  inactive: InactiveReading,
  liveActive: ProviderRateLimits | null,
  hasRemote: boolean,
  isolated = false
): React.ReactNode {
  const { limits, isFetching, isReading } = resolveClaudeRowReading(
    target,
    inactive,
    liveActive,
    isolated
  )
  if (isReading) {
    return <AccountUsageReading />
  }
  if (limits) {
    return <AccountUsageGauge limits={limits} isFetching={isFetching} detailed />
  }
  // Why local only: an older host publishes no per-account readings, so "unavailable" could be false.
  return claudeInactiveUsageId(target) && !hasRemote ? <AccountUsageUnavailable /> : null
}
