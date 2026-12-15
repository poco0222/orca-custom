import { CUSTOM_BUILD } from '../../../../../shared/custom-build'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { AutomaticUpdateMode } from '../../../../../shared/updater/automatic-update-mode'

export function getAutomaticUpdatesSettingCopy(
  t: Translate = translate,
  mode: AutomaticUpdateMode = 'auto'
) {
  return {
    title: t('settings.automaticUpdates.title', 'Update behavior'),
    description: CUSTOM_BUILD
      ? getAutomaticUpdateModeDescription(mode, t)
      : t(
          'settings.automaticUpdates.description',
          'Choose whether Orca stays off, checks in the background, or installs eligible updates automatically.'
        )
  }
}

export function getAutomaticUpdateModeLabel(
  mode: AutomaticUpdateMode,
  t: Translate = translate
): string {
  switch (mode) {
    case 'off':
      return t('settings.automaticUpdates.modeOff', 'Off')
    case 'notify':
      return t('settings.automaticUpdates.modeNotify', 'Check')
    case 'auto':
      return CUSTOM_BUILD
        ? t('settings.customUpdate.prepare', 'Prepare')
        : t('settings.automaticUpdates.modeAuto', 'Install')
  }
}

export function getAutomaticUpdateModeDescription(
  mode: AutomaticUpdateMode,
  t: Translate = translate
): string {
  switch (mode) {
    case 'off':
      return t(
        'settings.automaticUpdates.modeOffDescription',
        'No background checks. Check manually anytime.'
      )
    case 'notify':
      return t(
        'settings.automaticUpdates.modeNotifyDescription',
        'Checks in the background and notifies you when an update is ready.'
      )
    case 'auto':
      if (CUSTOM_BUILD) {
        return t(
          'settings.customUpdate.auto',
          'Checks for and prepares new versions in the background. You choose when to restart.'
        )
      }
      return t(
        'settings.automaticUpdates.modeAutoDescription',
        'Downloads eligible updates and restarts to install them automatically.'
      )
  }
}
