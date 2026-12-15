import { useSyncExternalStore } from 'react'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { readIpcErrorDetail } from '@/runtime/errors/ipc-error'
import { toast } from 'sonner'
import type { UpdateStatus } from '../../../../../shared/updater/update-status-types'

export type CustomUpdate = NonNullable<UpdateStatus['custom']>
export type CustomUpdateStage = NonNullable<CustomUpdate['stage']>
export type CustomUpdateTarget = { version: string; digest: string }
export const CUSTOM_UPDATE_STAGES = [
  'fetch',
  'merge',
  'dependencies',
  'check',
  'build',
  'package',
  'verify'
] as const satisfies readonly CustomUpdateStage[]

export function readCustomUpdate(status: UpdateStatus): CustomUpdate | undefined {
  return status.state === 'idle' ? status.custom : undefined
}

/** Only a digest-bound candidate may be installed; the backend re-verifies both. */
export function customUpdateTarget(custom: CustomUpdate | undefined): CustomUpdateTarget | null {
  return (custom?.phase === 'ready' || custom?.phase === 'error') && custom.version && custom.digest
    ? { version: custom.version, digest: custom.digest }
    : null
}

export function customUpdateKey(custom: CustomUpdate | undefined): string {
  return custom ? [custom.phase, custom.version, custom.digest, custom.message].join('|') : ''
}

export function customStageText(stage: CustomUpdateStage | undefined, t: Translate): string {
  switch (stage) {
    case 'fetch':
      return t('settings.customUpdate.stage.fetch', 'Fetching source')
    case 'merge':
      return t('settings.customUpdate.stage.merge', 'Applying customizations')
    case 'dependencies':
      return t('settings.customUpdate.stage.dependencies', 'Installing dependencies')
    case 'check':
      return t('settings.customUpdate.stage.check', 'Running checks')
    case 'build':
      return t('settings.customUpdate.stage.build', 'Building')
    case 'package':
      return t('settings.customUpdate.stage.package', 'Packaging')
    case 'verify':
      return t('settings.customUpdate.stage.verify', 'Verifying')
    case undefined:
      return ''
  }
}

/** Real stage position, never an estimated percentage. */
export function customStageStep(stage: CustomUpdateStage | undefined): string {
  const index = stage ? CUSTOM_UPDATE_STAGES.indexOf(stage) : -1
  return index < 0 ? '' : `${index + 1}/${CUSTOM_UPDATE_STAGES.length}`
}

export function customUpdateText(custom: CustomUpdate | undefined, t: Translate = translate) {
  const version = custom?.version ?? ''
  switch (custom?.phase) {
    case 'checking':
      return t('settings.customUpdate.checking', 'Checking for updates…')
    case 'current':
      return t('settings.customUpdate.current', 'Up to date')
    case 'available':
      return t('settings.customUpdate.available', 'Version {{version}} is available.', { version })
    case 'building': {
      const stage = customStageText(custom.stage, t)
      return stage
        ? t('settings.customUpdate.buildingStage', 'Preparing {{version}}: {{stage}}…', {
            version,
            stage
          })
        : t('settings.customUpdate.building', 'Preparing {{version}}…', { version })
    }
    case 'ready':
      return t(
        'settings.customUpdate.ready',
        'Version {{version}} is ready. Your customizations and work are kept.',
        { version }
      )
    case 'installing':
      return t('settings.customUpdate.installing', 'Restarting to update…')
    case 'error': {
      const failed = t('settings.customUpdate.failed', "The update didn't finish. {{message}}", {
        message: customUpdateError(custom, t)
      }).trim()
      return customUpdateTarget(custom)
        ? [
            failed,
            t('settings.customUpdate.readyStill', 'Version {{version}} is still ready.', {
              version
            })
          ].join(' ')
        : failed
    }
    case undefined:
      return ''
  }
}

export function customUpdateError(custom: CustomUpdate, t: Translate): string {
  if (custom.message === 'confirmation') {
    return t(
      'settings.customUpdate.confirmation',
      'Reopen the main window and check for updates again to finish confirming this version.'
    )
  }
  return custom.message === 'busy' ? refusalText('busy', t) : (custom.message ?? '')
}

export function refusalText(reason: string, t: Translate): string {
  switch (reason) {
    case 'busy':
      return t(
        'settings.customUpdate.busy',
        'Orca is busy. Finish active work and close terminals or other Orca instances, then try again.'
      )
    case 'version-mismatch':
      return t(
        'settings.customUpdate.changed',
        'The prepared update changed. Check for updates again.'
      )
    default:
      return t('settings.customUpdate.refused', "Orca can't restart to update right now.")
  }
}

// One window shares a single restart request and the user's own choices across every surface.
export type CustomUpdateUiState = {
  restarting: boolean
  refusal: { key: string; text: string } | null
  dismissed: ReadonlySet<string>
  engaged: boolean
}
let ui: CustomUpdateUiState = {
  restarting: false,
  refusal: null,
  dismissed: new Set(),
  engaged: false
}
const listeners = new Set<() => void>()
function patch(next: Partial<CustomUpdateUiState>): void {
  ui = { ...ui, ...next }
  listeners.forEach((listener) => listener())
}
function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export function useCustomUpdateUi(): CustomUpdateUiState {
  return useSyncExternalStore(subscribe, () => ui)
}
export type CustomUpdateSurface = 'card' | 'pill'
export function isCustomUpdateDismissed(
  state: CustomUpdateUiState,
  surface: CustomUpdateSurface,
  custom: CustomUpdate | undefined
): boolean {
  return state.dismissed.has(`${surface}:${customUpdateKey(custom)}`)
}
export function dismissCustomUpdate(
  surface: CustomUpdateSurface,
  custom: CustomUpdate | undefined
): void {
  const dismissed = new Set(ui.dismissed).add(`${surface}:${customUpdateKey(custom)}`)
  patch(surface === 'card' ? { dismissed, engaged: false } : { dismissed })
}
/** A notice the main process addressed to this window counts as the user's attention. */
export function noteCustomUpdateNotice(manual = false): void {
  if (manual) {
    engage()
    return
  }
  patch({ engaged: true })
}

/** Background checks stay in the sidebar; the card follows what the user started or was told. */
export function isCustomUpdateCardVisible(
  custom: CustomUpdate | undefined,
  state: CustomUpdateUiState
): boolean {
  if (!custom || isCustomUpdateDismissed(state, 'card', custom)) {
    return false
  }
  switch (custom.phase) {
    case 'installing':
      return true
    case 'ready':
      return !custom.quiet || state.engaged
    case 'checking':
      return false
    case 'current':
    case 'available':
    case 'building':
    case 'error':
      return state.engaged
  }
}

export function isCustomUpdatePillVisible(
  custom: CustomUpdate | undefined,
  state: CustomUpdateUiState
): boolean {
  if (!custom || isCustomUpdateDismissed(state, 'pill', custom)) {
    return false
  }
  switch (custom.phase) {
    case 'current':
      return false
    case 'checking':
      return state.engaged
    case 'available':
    case 'building':
    case 'ready':
    case 'installing':
    case 'error':
      return true
  }
}

// A rejected request leaves the status untouched, so the toast is the only feedback.
function reportFailure(title: string, error: unknown): void {
  console.error(error)
  toast.error(title, { description: readIpcErrorDetail(error) ?? String(error) })
}

/** An explicit request re-opens card feedback the user dismissed for an earlier attempt. */
function engage(): void {
  const dismissed = new Set([...ui.dismissed].filter((key) => !key.startsWith('card:')))
  patch({ engaged: true, refusal: null, dismissed })
}

export function checkCustomUpdate(): void {
  engage()
  void window.api.updater
    .check()
    .catch((error: unknown) =>
      reportFailure(
        translate('settings.customUpdate.checkFailed', "Couldn't check for updates."),
        error
      )
    )
}
export function prepareCustomUpdate(): void {
  engage()
  void window.api.updater
    .download()
    .catch((error: unknown) =>
      reportFailure(
        translate('settings.customUpdate.prepareFailed', "Couldn't start preparing the update."),
        error
      )
    )
}
/** The backend cancels preparation only; checking runs to completion. */
export function cancelCustomUpdate(): void {
  patch({ engaged: false })
  void window.api.updater
    .cancelCustomUpdate?.()
    .catch((error: unknown) =>
      reportFailure(
        translate('settings.customUpdate.cancelFailed', "Couldn't cancel the update."),
        error
      )
    )
}

/** Restart happens only here, from an explicit click on a digest-bound candidate. */
export function restartToCustomUpdate(custom: CustomUpdate | undefined, t: Translate): void {
  const target = customUpdateTarget(custom)
  if (!target || ui.restarting) {
    return
  }
  const key = customUpdateKey(custom)
  patch({ restarting: true, refusal: null, engaged: true })
  void window.api.updater.quitAndInstall(target).then(
    (admission) =>
      patch({
        restarting: false,
        refusal: admission.accepted ? null : { key, text: refusalText(admission.reason, t) }
      }),
    (error: unknown) =>
      patch({
        restarting: false,
        refusal: { key, text: readIpcErrorDetail(error) ?? String(error) }
      })
  )
}
