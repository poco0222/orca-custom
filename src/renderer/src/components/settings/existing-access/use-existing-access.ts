import { useCallback, useEffect, useRef, useState } from 'react'
import { useMountedRef } from '@/hooks/useMountedRef'
import type { RuntimeAccessGrant } from '../../../../../shared/remote-runtime/host-catalog/runtime-access-grants'

/** Pairings from before device access was retired. The host refuses their sign-in; only the record is left. */
export type OldDeviceAccess = { deviceId: string; name: string; pairedAt: number }

type ExistingAccess<T> = {
  /** `null` means the list failed to load. */
  entries: readonly T[] | null | undefined
  reload: () => Promise<void>
  drop: (deviceId: string) => void
}

function useExistingAccess<T extends { deviceId: string }>(
  load: () => Promise<readonly T[]>
): ExistingAccess<T> {
  const [entries, setEntries] = useState<readonly T[] | null>()
  const mountedRef = useMountedRef()
  const latestRequest = useRef(0)

  const reload = useCallback(async () => {
    const request = ++latestRequest.current
    const next = await load().catch(() => null)
    if (mountedRef.current && request === latestRequest.current) {
      setEntries(next)
    }
  }, [load, mountedRef])

  useEffect(() => {
    const refresh = (): void => void reload()
    const unsubscribe = window.api.mobile.onDevicesChanged(refresh)
    window.addEventListener('focus', refresh)
    refresh()
    return () => {
      latestRequest.current += 1
      unsubscribe()
      window.removeEventListener('focus', refresh)
    }
  }, [reload])

  const drop = useCallback((deviceId: string) => {
    setEntries((current) => current?.filter((entry) => entry.deviceId !== deviceId) ?? current)
  }, [])

  return { entries, reload, drop }
}

const loadGrants = async (): Promise<RuntimeAccessGrant[]> =>
  (await window.api.mobile.listRuntimeAccessGrants()).grants
const loadOldDevices = async (): Promise<OldDeviceAccess[]> =>
  (await window.api.mobile.listDevices()).devices

/** Links other clients still use, or may yet use, to reach this computer. */
export const useRuntimeAccessGrants = (): ExistingAccess<RuntimeAccessGrant> =>
  useExistingAccess(loadGrants)
export const useOldDeviceAccess = (): ExistingAccess<OldDeviceAccess> =>
  useExistingAccess(loadOldDevices)
