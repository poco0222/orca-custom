import React, { useCallback, useId, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { UsageRosterPanel } from './usage/UsageRosterPanel'
import { USAGE_PANEL_PROPS } from './composition/status-bar-context-menu-policy'
import { StatusBarUsageEmptyCta } from './usage/StatusBarUsageEmptyCta'
import { StatusBarUsageChangeNotices } from './usage/StatusBarUsageChangeNotices'
import { ClaudeSwitcherMenu } from './accounts/ClaudeSwitcherMenu'
import { CodexSwitcherMenu } from './accounts/CodexSwitcherMenu'
import { AntigravitySwitcherMenu } from './accounts/AntigravitySwitcherMenu'
import { isUsageDialogTarget, ProviderDetailsMenu } from './usage/ProviderDetailsMenu'
import { isUsageOptionsMenuTarget } from './usage/UsageOptionsMenu'
import {
  ClippedRowProviderSegment,
  ProviderSegment,
  isUsageUrgent
} from './usage/StatusBarProviderSegment'
import { UsageOverflowChip } from './usage/usage-overflow-chip'
import { getUsageChipDescription } from './usage/UsageErrorAlert'
import {
  USAGE_ROW_LEVELS,
  chooseUsageRowLayout,
  type UsageChipFacts,
  type UsageRowLayout
} from './composition/status-bar-usage-collapse'
import type { ProviderRateLimits } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { useUsageRowWidths } from './composition/use-usage-row-widths'
import { UsageProviderMenu } from './usage/UsageProviderMenu'
import { formatUsageChipTitle } from './usage/usage-chip-title'
import { getStatusBarUsageSections } from './composition/status-bar-usage-sections'
import { getUsageProviderAccountsSectionId } from './usage/usage-provider-settings-target'
import { UsageUnitLabel, usageChipShowsPercentage } from './usage/usage-unit-label'
import type { useStatusBarController } from './composition/use-status-bar-controller'
import { isOwnerNotSetUpPlaceholder } from './usage/owner-usage-rate-limits'

type StatusBarController = NonNullable<ReturnType<typeof useStatusBarController>>

type ProviderId = ProviderRateLimits['provider']

/** Readings re-sort the row, so an open panel holds the order it opened with and stays put. */
function useHeldRowOrder(providers: ProviderRateLimits[]): {
  rowProviders: ProviderRateLimits[]
  openProvider: ProviderId | null
  onPresenceChange: (provider: ProviderId, present: boolean) => void
} {
  const [openProvider, setOpenProvider] = useState<ProviderId | null>(null)
  const ids = providers.map((p) => p.provider)
  const [order, setOrder] = useState(ids)
  if (openProvider === null && order.join() !== ids.join()) {
    setOrder(ids)
  }
  const onPresenceChange = useCallback((provider: ProviderId, present: boolean) => {
    setOpenProvider((current) => (present ? provider : current === provider ? null : current))
  }, [])
  const rank = (p: ProviderRateLimits): number => {
    const index = order.indexOf(p.provider)
    return index === -1 ? order.length : index
  }
  return {
    rowProviders:
      openProvider === null ? providers : [...providers].sort((a, b) => rank(a) - rank(b)),
    openProvider,
    onPresenceChange
  }
}

/** The status bar's per-provider usage buttons, the usage overview and the refresh button. */
export function StatusBarUsageArea({
  controller
}: {
  controller: StatusBarController
}): React.JSX.Element {
  const t = useTranslate()
  const [usageAreaRef, usageWidths] = useUsageRowWidths()
  const {
    anyFetching,
    anyVisible,
    canSignInFromUsageRow,
    handleManageAccounts,
    handleOpenProviderAccounts,
    handleRefresh,
    handleRefreshProvider,
    handleUsageDetails,
    handleUsageMenuOpenChange,
    hasVisibleUsageMeters,
    isEmptyUsageState,
    isProviderRefreshing,
    isRefreshing,
    ownerUsage,
    remoteOwner,
    rosterProviders,
    showEmptyUsageCta,
    statusBarUsageMode,
    usageMachine,
    usageSurface,
    usageMenuFocusHandoff,
    usageMenuOpen,
    usagePercentageDisplay
  } = controller
  const { rowProviders, openProvider, onPresenceChange } = useHeldRowOrder(rosterProviders)
  const levelMode = (level: number) =>
    USAGE_ROW_LEVELS[level]?.tightestOnly ? 'compact' : statusBarUsageMode
  const chipFacts: UsageChipFacts[] = rowProviders.map((p) => ({
    provider: p.provider,
    pinned: p.provider === openProvider,
    urgent: isUsageUrgent(p),
    percentage: [
      usageChipShowsPercentage(p, levelMode(0), t),
      usageChipShowsPercentage(p, levelMode(1), t),
      usageChipShowsPercentage(p, levelMode(2), t)
    ]
  }))
  const usageLayout: UsageRowLayout = usageWidths
    ? chooseUsageRowLayout(usageWidths, chipFacts)
    : { level: 0, collapsed: [] }
  const usageMode = levelMode(usageLayout.level)
  const usageCompact = USAGE_ROW_LEVELS[usageLayout.level]?.compact ?? false
  const shownProviders = rowProviders.filter((p) => !usageLayout.collapsed.includes(p.provider))
  const hiddenProviders = rowProviders.filter((p) => usageLayout.collapsed.includes(p.provider))
  const showUnitLabel = shownProviders.some((p) => usageChipShowsPercentage(p, usageMode, t))
  // Why: a folded chip's alert shows nowhere in the bar, so the overview button carries its message.
  const alertDescriptionId = useId()
  const alertDescription = hiddenProviders
    .map((p) => getUsageChipDescription(p, t))
    .filter(Boolean)
    .join('. ')
  // Why the setting, not usageMode: the measured gap and label must not depend on the layout choice.
  const compactBar = statusBarUsageMode === 'compact'
  // Why: a WSL distro's accounts are managed on this device, so its rows stay actionable.
  const actionsAvailable =
    remoteOwner === null ||
    remoteOwner.environmentId !== null ||
    remoteOwner.wslDistro !== undefined
  // The hover fill is drawn outside the box: the measuring copies have no button around them.
  const buttonClass = cn(
    'relative isolate inline-flex cursor-pointer items-center rounded-md outline-none',
    'before:absolute before:-z-10 before:rounded-md before:transition-colors motion-reduce:before:transition-none',
    'hover:before:bg-accent data-[state=open]:before:bg-accent focus-visible:before:ring-2 focus-visible:before:ring-ring',
    compactBar ? 'before:-inset-x-1 before:-inset-y-0.5' : 'before:inset-0'
  )
  const openProviderAccounts = (provider: ProviderId): void => {
    if (getUsageProviderAccountsSectionId(provider) || remoteOwner) {
      handleOpenProviderAccounts(provider)
    } else {
      handleManageAccounts()
    }
  }

  // Why: usage gives way first, but keeps enough width to stay clickable; its popover holds
  // every provider. Its form is chosen from widths measured off-layout (see useUsageRowWidths).
  return (
    <div
      ref={usageAreaRef}
      data-usage-area=""
      className={cn(
        'relative flex flex-1 items-center overflow-clip [overflow-clip-margin:3px] text-[11px]',
        hasVisibleUsageMeters ? 'min-w-16' : 'min-w-0'
      )}
    >
      <div data-usage-row="" className="flex shrink-0 items-center gap-3">
        {isEmptyUsageState ? (
          showEmptyUsageCta ? (
            <StatusBarUsageEmptyCta remoteOwner={remoteOwner} />
          ) : null
        ) : usageSurface === 'menu' ? (
          <StatusBarUsageChangeNotices hasVisibleUsageMeters={hasVisibleUsageMeters}>
            <div
              data-usage-trigger=""
              className={cn(
                'inline-flex items-center px-1 py-0.5',
                // Detailed chips carry their own fill; not gap-3, which older custom.css widened.
                compactBar ? 'gap-3.5' : 'gap-1.5'
              )}
            >
              {showUnitLabel ? <UsageUnitLabel display={usagePercentageDisplay} /> : null}
              {shownProviders.map((p) => (
                <UsageProviderMenu
                  key={p.provider}
                  p={p}
                  ownerUsage={ownerUsage}
                  hostLabel={remoteOwner?.label}
                  actionsAvailable={actionsAvailable}
                  refresh={{
                    onRefreshProvider: (provider) => void handleRefreshProvider(provider),
                    isProviderRefreshing
                  }}
                  canSignIn={canSignInFromUsageRow}
                  onOpenAccounts={openProviderAccounts}
                  onPresenceChange={onPresenceChange}
                  description={
                    getUsageChipDescription(p, t) ??
                    formatUsageChipTitle(
                      p,
                      getStatusBarUsageSections(p, 'compact', t)[0],
                      usagePercentageDisplay,
                      t
                    )
                  }
                  className={buttonClass}
                >
                  <ClippedRowProviderSegment
                    p={p}
                    compact={usageCompact}
                    display={usagePercentageDisplay}
                    mode={usageMode}
                    barMode={statusBarUsageMode}
                    hostLabel={remoteOwner?.label}
                  />
                </UsageProviderMenu>
              ))}
              <DropdownMenu
                open={usageMenuOpen}
                onOpenChange={handleUsageMenuOpenChange}
                modal={false}
              >
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    data-usage-overview=""
                    className={buttonClass}
                    aria-label={t('auto.components.status.bar.UsageRosterPanel.title', 'Usage')}
                    aria-describedby={alertDescription ? alertDescriptionId : undefined}
                    title={remoteOwner?.label}
                  >
                    {alertDescription ? (
                      <span id={alertDescriptionId} className="sr-only">
                        {alertDescription}
                      </span>
                    ) : null}
                    {/* A picked machine with no usage still needs something to click. */}
                    {rosterProviders.length === 0 ? (
                      <span className="text-muted-foreground">
                        {t('auto.components.status.bar.UsageRosterPanel.title', 'Usage')}
                      </span>
                    ) : (
                      <UsageOverflowChip
                        hidden={hiddenProviders}
                        providerCount={rosterProviders.length}
                        display={usagePercentageDisplay}
                        hostLabel={remoteOwner?.label}
                      />
                    )}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  {...USAGE_PANEL_PROPS}
                  side="top"
                  align="start"
                  sideOffset={8}
                  // Reserve footer height so the popover and drill-in submenus stay above the status bar.
                  collisionPadding={{ top: 8, bottom: 32, left: 8, right: 8 }}
                  variant="picker"
                  className="w-[440px] max-w-[calc(100vw-1rem)]"
                  onInteractOutside={(event) => {
                    if (
                      isUsageDialogTarget(event.target) ||
                      isUsageOptionsMenuTarget(event.target)
                    ) {
                      event.preventDefault()
                    }
                  }}
                  onPointerDownOutside={(event) => {
                    if (
                      isUsageDialogTarget(event.target) ||
                      isUsageOptionsMenuTarget(event.target)
                    ) {
                      event.preventDefault()
                      return
                    }
                    usageMenuFocusHandoff.onPointerDownOutside()
                  }}
                  onCloseAutoFocus={usageMenuFocusHandoff.onCloseAutoFocus}
                >
                  <UsageRosterPanel
                    actionsAvailable={actionsAvailable}
                    providers={rosterProviders}
                    display={usagePercentageDisplay}
                    machine={usageMachine}
                    statusBarUsageMode={statusBarUsageMode}
                    isRefreshing={isRefreshing || anyFetching}
                    onRefresh={handleRefresh}
                    isProviderRefreshing={isProviderRefreshing}
                    onRefreshProvider={(provider) => void handleRefreshProvider(provider)}
                    onOpenProvider={handleOpenProviderAccounts}
                    onSignIn={handleOpenProviderAccounts}
                    canSignIn={canSignInFromUsageRow}
                    onManageAccounts={handleManageAccounts}
                    onUsageDetails={handleUsageDetails}
                    renderRow={(p, rowNode, renderRowWithAction) => {
                      // Why: a placeholder has nothing to drill into; its row opens the host's accounts.
                      if (isOwnerNotSetUpPlaceholder(p)) {
                        return null
                      }
                      // Claude/Codex detail panels also expose account switching and runtime controls.
                      if (p.provider === 'claude') {
                        return (
                          <ClaudeSwitcherMenu
                            claude={p}
                            ownerUsage={ownerUsage}
                            asSubmenu
                            triggerContent={rowNode}
                            renderTriggerContent={renderRowWithAction}
                          />
                        )
                      }
                      if (p.provider === 'codex') {
                        return (
                          <CodexSwitcherMenu
                            codex={p}
                            ownerUsage={ownerUsage}
                            asSubmenu
                            triggerContent={rowNode}
                            renderTriggerContent={renderRowWithAction}
                          />
                        )
                      }
                      if (p.provider === 'antigravity') {
                        return (
                          <AntigravitySwitcherMenu
                            antigravity={p}
                            ownerUsage={ownerUsage}
                            asSubmenu
                            triggerContent={rowNode}
                          />
                        )
                      }
                      return (
                        <ProviderDetailsMenu
                          provider={p}
                          asSubmenu
                          triggerContent={rowNode}
                          ariaLabel={t(
                            'auto.components.status.bar.UsageRosterPanel.openDetails',
                            'Open usage details'
                          )}
                        />
                      )
                    }}
                  />
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </StatusBarUsageChangeNotices>
        ) : null}
        {anyVisible && !isEmptyUsageState && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                data-usage-refresh=""
                onClick={handleRefresh}
                disabled={isRefreshing}
                className="p-0.5 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors disabled:opacity-40"
                aria-label={t(
                  'auto.components.status.bar.StatusBar.3325d996cb',
                  'Refresh rate limits'
                )}
              >
                <RefreshCw
                  size={11}
                  className={isRefreshing || anyFetching ? 'animate-spin' : ''}
                />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={6}>
              {t('auto.components.status.bar.StatusBar.c8857b40f7', 'Refresh usage data')}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
      {hasVisibleUsageMeters ? (
        // Why: every chip in every form, never shown and never changed by the layout choice.
        <div
          aria-hidden="true"
          inert
          className="pointer-events-none invisible absolute left-0 top-0 flex w-max items-center"
        >
          <span data-measure-unit="" className="inline-flex">
            <UsageUnitLabel display={usagePercentageDisplay} />
          </span>
          {rosterProviders.flatMap((p) =>
            USAGE_ROW_LEVELS.map((level, index) => (
              <span
                key={`${p.provider}-${index}`}
                data-measure-chip={p.provider}
                data-measure-level={index}
                className="inline-flex"
              >
                <ProviderSegment
                  p={p}
                  compact={level.compact}
                  display={usagePercentageDisplay}
                  mode={levelMode(index)}
                  barMode={statusBarUsageMode}
                  countdownActive={false}
                  measuring
                />
              </span>
            ))
          )}
          <span data-measure-overview="" className="inline-flex">
            <UsageOverflowChip
              hidden={[]}
              providerCount={rosterProviders.length}
              display={usagePercentageDisplay}
            />
          </span>
        </div>
      ) : null}
    </div>
  )
}
