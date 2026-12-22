import { useCallback, useEffect, useRef, useState } from 'react'
import { useMountedRef } from '@/hooks/useMountedRef'
import type { RuntimeAccessGrant } from '../../../../../shared/remote-runtime/host-catalog/runtime-access-grants'

/** Links other clients still use to reach this computer. `null` means the list failed to load. */
export function useRuntimeAccessGrants(): {
  grants: RuntimeAccessGrant[] | null | undefined
  reload: () => Promise<void>
  drop: (deviceId: string) => void
} {
  const [grants, setGrants] = useState<RuntimeAccessGrant[] | null>()
  const mountedRef = useMountedRef()
  const latestRequest = useRef(0)

  const reload = useCallback(async () => {
    const request = ++latestRequest.current
    const result = await window.api.mobile.listRuntimeAccessGrants().catch(() => null)
    if (mountedRef.current && request === latestRequest.current) {
      setGrants(result?.grants ?? null)
    }
  }, [mountedRef])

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
    setGrants((current) => current?.filter((grant) => grant.deviceId !== deviceId) ?? current)
  }, [])

  return { grants, reload, drop }
}
