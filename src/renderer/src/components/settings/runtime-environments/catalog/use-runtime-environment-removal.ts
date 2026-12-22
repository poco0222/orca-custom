import { useState, type MutableRefObject } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { readIpcErrorDetail } from '@/runtime/errors/ipc-error'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import type { PublicKnownRuntimeEnvironment } from '../../../../../../shared/remote-runtime/host-catalog/runtime-environments'
import { isRuntimeEnvironmentRemovalBlocked } from './runtime-environment-host-details'
import { forgetCachedRuntimeHostDetails } from './use-runtime-environment-catalog'
import { warnWslHostServerStop } from '../../../sidebar/host-lifecycle/wsl-host-removal'

export function useRuntimeEnvironmentRemoval({
  settings,
  mountedRef,
  loadEnvironments
}: {
  settings: GlobalSettings
  mountedRef: MutableRefObject<boolean>
  loadEnvironments: () => Promise<void>
}) {
  const t = useTranslate()
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [removeError, setRemoveError] = useState<string | null>(null)

  const removeEnvironment = async (
    environment: PublicKnownRuntimeEnvironment
  ): Promise<boolean> => {
    setRemovingId(environment.id)
    setRemoveError(null)
    try {
      if (isRuntimeEnvironmentRemovalBlocked(settings.activeRuntimeEnvironmentId, environment.id)) {
        if (mountedRef.current) {
          setRemoveError(
            t(
              'auto.components.settings.RuntimeEnvironmentsPane.removeDefaultServerRowMenuBlocked',
              'This server is the default host for new projects. Change the default from a server’s ⋯ menu before removing it.'
            )
          )
        }
        return false
      }
      const removal = await window.api.runtimeEnvironments.remove({ selector: environment.id })
      forgetCachedRuntimeHostDetails(environment.id)
      await loadEnvironments()
      // A WSL host whose Remove couldn't prove its server stopped says so instead of "Removed".
      if (mountedRef.current && !warnWslHostServerStop(removal?.serverStop)) {
        toast.success(
          t('auto.components.settings.RuntimeEnvironmentsPane.b5b5114cb0', 'Removed {{value0}}.', {
            value0: environment.name
          })
        )
      }
      return true
    } catch (error) {
      const message =
        readIpcErrorDetail(error) ??
        t(
          'auto.components.settings.RuntimeEnvironmentsPane.actionErrors.removeFailed',
          'Failed to remove runtime environment.'
        )
      if (mountedRef.current) {
        setRemoveError(message)
        toast.error(message)
      }
      return false
    } finally {
      if (mountedRef.current) {
        setRemovingId(null)
      }
    }
  }

  return { removingId, removeError, setRemoveError, removeEnvironment }
}
