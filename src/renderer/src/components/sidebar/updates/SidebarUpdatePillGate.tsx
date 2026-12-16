import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import React, { Suspense } from 'react'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { CUSTOM_BUILD } from '../../../../../shared/custom-build'
import {
  isCustomUpdatePillVisible,
  readCustomUpdate,
  useCustomUpdateUi
} from '../../maintenance/custom-update/custom-update-model'
import { classifyAppKind } from './sidebar-update-pill-model'

const SidebarUpdatePill = lazy(() =>
  import('./SidebarUpdatePill').then((m) => ({ default: m.SidebarUpdatePill }))
)
const CustomUpdatePill = lazy(() =>
  import('./CustomUpdatePill').then((m) => ({ default: m.CustomUpdatePill }))
)

const CustomUpdatePillGate = React.memo(function CustomUpdatePillGate() {
  const custom = readCustomUpdate(useAppStoreKey('updateStatus'))
  const ui = useCustomUpdateUi()
  return isCustomUpdatePillVisible(custom, ui) ? (
    <Suspense fallback={null}>
      <CustomUpdatePill />
    </Suspense>
  ) : null
})

const StockUpdatePillGate = React.memo(function StockUpdatePillGate() {
  const show = useAppStoreFields(
    ['updateStatus', 'dismissedUpdateVersion', 'updateUserInitiatedCycle'],
    ({
      updateStatus: status,
      dismissedUpdateVersion: dismissed,
      updateUserInitiatedCycle: initiated
    }) => !!classifyAppKind(status, dismissed, initiated, isPairedWebClientWindow())
  )
  return show ? (
    <Suspense fallback={null}>
      <SidebarUpdatePill />
    </Suspense>
  ) : null
})

// Orca Custom's local builds stay out of the stock pill, which may install on its own.
export const SidebarUpdatePillGate = React.memo(function SidebarUpdatePillGate() {
  return CUSTOM_BUILD && !isPairedWebClientWindow() ? (
    <CustomUpdatePillGate />
  ) : (
    <StockUpdatePillGate />
  )
})
