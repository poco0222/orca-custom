import { Check } from 'lucide-react'
import React from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import { cn } from '@/lib/class-names'
import { recomputeOn } from '@/lib/recompute-on'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { getBlockedUsageWindows } from '../../../../../shared/agent-usage/rate-limits/rate-limit-spent-windows'
import {
  normalizeUsagePercentageDisplay,
  type UsagePercentageDisplay
} from '../../../../../shared/agent-usage/display/usage-percentage-display'
import { getProviderUsageStatusLabel } from '../../../../../shared/agent-usage/status-copy/usage-error-copy'
import { formatTimeAgo, ProviderPanel } from '../usage/provider-usage-panel'
import { formatBlockedUsageReason } from '../usage/usage-blocked-reason'
import { usedSections, type UsageSection } from '../usage/usage-headline-sections'
import { UsageBar, UsageDisplayToggle, UsageValue } from '../usage/usage-meter'
import { formatUsagePercentageLabel } from '../usage/usage-percentage-label'
import { formatResetsInCaption, validResetAt } from '../usage/usage-reset-caption'
import { getUsageRosterRowState } from '../usage/usage-roster-row-state'
import { useResetCountdownClock } from '../usage/useResetCountdownClock'

const RESET_AT_FORMAT: Intl.DateTimeFormatOptions = {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit'
}

export type ComparedAccount = {
  key: string
  label: string
  /** Secondary line, e.g. workspace or the ID that tells same-email accounts apart. */
  detail?: string | null
  active: boolean
  /** Only a reading that names this account; null when there is none to show. */
  limits: ProviderRateLimits | null
  isFetching: boolean
  /** Said in place of the windows when `limits` cannot say it. */
  emptyLabel?: React.ReactNode
  /** The selected account's own errors and balances; replaces the generic labels. */
  status?: React.ReactNode
  /** The selected account's resets, below its windows. */
  footer?: React.ReactNode
  /** Beside the Switch button, e.g. Sign in. */
  action?: React.ReactNode
  /** Omitted when this account is already the one in use. */
  onSwitch?: () => void
  switchDisabled?: boolean
}

/** What the selected account says beyond its windows: a failure, a balance or its billing source. */
export function selectedAccountStatus(
  limits: ProviderRateLimits | null,
  usageSignInHint?: string
): React.ReactNode {
  const says =
    limits?.error ||
    limits?.status === 'error' ||
    limits?.status === 'unavailable' ||
    limits?.extraUsage ||
    limits?.prepaidBalance
  return says ? <SelectedAccountStatus limits={limits} usageSignInHint={usageSignInHint} /> : null
}

function SelectedAccountStatus({
  limits,
  usageSignInHint
}: {
  limits: ProviderRateLimits | null
  usageSignInHint?: string
}): React.JSX.Element {
  const display = normalizeUsagePercentageDisplay(useAppStoreKey('usagePercentageDisplay'))
  return (
    <ProviderPanel
      p={limits}
      embedded
      showWindows={false}
      showResetCredits={false}
      usageSignInHint={usageSignInHint}
      usagePercentageDisplay={display}
    />
  )
}

/** One column per window any account reports, so the same window lines up down the list. */
function getComparisonColumns(readings: readonly UsageSection[][]): string[] {
  const widestFirst = [...readings].sort((a, b) => b.length - a.length)
  return [...new Set(widestFirst.flatMap((sections) => sections.map(({ label }) => label)))]
}

function UsageCell({
  limits,
  section,
  display,
  now,
  blockedReason
}: {
  limits: ProviderRateLimits
  section: UsageSection
  display: UsagePercentageDisplay
  now: number
  blockedReason?: string | null
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const { label, window } = section
  const caption = formatResetsInCaption(window.resetsAt, now, intlLocale, t)
  const resetsAt = validResetAt(window.resetsAt)
  const blocked = blockedReason !== undefined
  return (
    <div
      role="img"
      data-usage-window={label}
      aria-label={[
        `${label}: ${formatUsagePercentageLabel(window.usedPercent, display, t)}`,
        caption,
        blockedReason
      ]
        .filter(Boolean)
        .join(', ')}
      title={
        blockedReason ??
        (resetsAt === null
          ? undefined
          : uiDateTimeFormat(RESET_AT_FORMAT, intlLocale).format(resetsAt))
      }
      className={cn('flex min-w-0 flex-col gap-1', blocked && 'opacity-50')}
    >
      <span className="flex items-baseline justify-between gap-1.5">
        <span className="min-w-0 truncate text-2xs text-muted-foreground">{label}</span>
        <UsageValue
          usedPercent={window.usedPercent}
          display={display}
          className="shrink-0 text-xs font-semibold text-foreground"
        />
      </span>
      <UsageBar
        usedPercent={window.usedPercent}
        display={display}
        tone={blocked || limits.status === 'error' ? 'plain' : 'health'}
        trackClassName="bg-foreground/10"
        className="h-[5px] w-full"
      />
      <span className="min-h-[15px] truncate text-3xs tabular-nums text-muted-foreground">
        {caption}
      </span>
    </div>
  )
}

function ComparedAccountRow({
  account,
  sections,
  columns,
  display,
  now
}: {
  account: ComparedAccount
  sections: UsageSection[]
  columns: readonly string[]
  display: UsagePercentageDisplay
  now: number
}): React.JSX.Element {
  const t = useTranslate()
  const { label, active, limits } = account
  const blocked = limits ? getBlockedUsageWindows(limits) : null
  const updatedAt = limits?.updatedAt
  const updated =
    updatedAt && sections.length > 0
      ? t('auto.components.status.bar.tooltip.updatedAgo', 'Updated {{time}}', {
          time: recomputeOn([now], () => formatTimeAgo(updatedAt, t))
        })
      : null
  const detail = [account.detail, updated].filter(Boolean).join(' · ')
  // The selected account's status already carries its failure.
  const staleLabel =
    !account.status && limits?.status === 'error' && sections.length > 0
      ? getProviderUsageStatusLabel(limits, t)
      : null
  const emptyLabel =
    account.emptyLabel ??
    (limits && !account.status ? getUsageRosterRowState(limits, false, t).statusLabel : null)

  return (
    <div
      role="group"
      aria-label={detail ? `${label}, ${detail}` : label}
      aria-current={active ? 'true' : undefined}
      data-usage-account=""
      data-current={active ? 'true' : undefined}
      className="flex flex-col gap-2 rounded-[8px] px-2.5 py-2 data-[current=true]:bg-foreground/7"
    >
      <div className="flex min-h-6 items-center gap-2">
        <div className="min-w-0 flex-1" title={detail ? `${label}\n${detail}` : label}>
          <div className="truncate text-xs font-medium text-foreground">{label}</div>
          {detail ? <div className="truncate text-3xs text-muted-foreground">{detail}</div> : null}
        </div>
        {active ? (
          <span className="flex shrink-0 items-center gap-1 text-2xs text-muted-foreground">
            <Check aria-hidden="true" className="size-3" />
            {t('auto.components.status.bar.StatusBar.ff0fbe9311', 'Active')}
          </span>
        ) : null}
        {account.action}
        {account.onSwitch ? (
          <DropdownMenuItem
            asChild
            disabled={account.switchDisabled}
            textValue={label}
            variant="account-row-action"
            onSelect={(event) => {
              // Why: the menu stays open so the result and any restart prompt show in place.
              event.preventDefault()
              account.onSwitch?.()
            }}
          >
            <Button
              type="button"
              variant="soft-fill"
              size="xs"
              disabled={account.switchDisabled}
              aria-label={t(
                'auto.components.status.bar.AccountUsageComparison.switchTo',
                'Switch to {{account}}',
                { account: label }
              )}
            >
              {t('auto.components.status.bar.AccountUsageComparison.switch', 'Switch')}
            </Button>
          </DropdownMenuItem>
        ) : null}
      </div>
      {limits && sections.length > 0 ? (
        <div
          className={cn(
            'grid grid-cols-2 gap-x-4 gap-y-2',
            columns.length === 1 && 'grid-cols-1',
            columns.length === 3 && '@min-[340px]:grid-cols-3',
            account.isFetching && 'animate-pulse motion-reduce:animate-none'
          )}
        >
          {columns.map((column) => {
            const section = sections.find((entry) => entry.label === column)
            return section ? (
              <UsageCell
                key={column}
                limits={limits}
                section={section}
                display={display}
                now={now}
                blockedReason={
                  blocked?.has(section.window)
                    ? formatBlockedUsageReason(limits, blocked.get(section.window), now, t)
                    : undefined
                }
              />
            ) : (
              <div
                key={column}
                className="flex items-baseline justify-between text-2xs text-muted-foreground"
              >
                <span className="min-w-0 truncate">{column}</span>
                <span>--</span>
              </div>
            )
          })}
        </div>
      ) : emptyLabel ? (
        <div className="text-2xs text-muted-foreground">{emptyLabel}</div>
      ) : null}
      {staleLabel ? <div className="text-3xs text-muted-foreground">{staleLabel}</div> : null}
      {account.status}
      {account.footer}
    </div>
  )
}

/** A provider's accounts as rows of the same windows; only the Switch button changes the account. */
export function AccountUsageComparison({
  accounts
}: {
  accounts: readonly ComparedAccount[]
}): React.JSX.Element {
  const t = useTranslate()
  const display = normalizeUsagePercentageDisplay(useAppStoreKey('usagePercentageDisplay'))
  const readings = accounts.map(({ limits }) => (limits ? usedSections(limits, t) : []))
  const now = useResetCountdownClock(
    readings.flatMap((sections) => sections.map(({ window }) => window.resetsAt))
  )
  const columns = getComparisonColumns(readings)
  return (
    <div className="@container">
      <div className="flex items-center justify-between gap-2 pb-1 pl-2.5">
        <span className="text-2xs font-medium text-muted-foreground">
          {t('auto.components.status.bar.AccountSwitchList.accounts', 'Accounts')}
        </span>
        <UsageDisplayToggle asMenuItem />
      </div>
      <div className="flex flex-col gap-1">
        {accounts.map((account, index) => (
          <ComparedAccountRow
            key={account.key}
            account={account}
            sections={readings[index]}
            columns={columns}
            display={display}
            now={now}
          />
        ))}
      </div>
    </div>
  )
}
