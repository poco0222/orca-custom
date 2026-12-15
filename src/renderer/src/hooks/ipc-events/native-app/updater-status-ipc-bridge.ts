import {
  customUpdateText,
  noteCustomUpdateNotice,
  readCustomUpdate
} from '@/components/maintenance/custom-update/custom-update-model'
import { isMainWindow } from '@/lib/workspace/ownership/window-ownership-client'
import { toast } from 'sonner'
import type { UpdateStatus } from '../../../../../shared/updater/update-status-types'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '../../../store/index'

const AUTOMATIC_UPDATE_TOAST_ID = 'automatic-desktop-update'

function applyUpdaterStatus(status: UpdateStatus): void {
  const { updateStatus: previous, setUpdateStatus } = useAppStore.getState()
  setUpdateStatus(status)
  const custom = readCustomUpdate(status)
  if (custom?.manual || custom?.notify) {
    if (isMainWindow()) {
      noteCustomUpdateNotice(custom.manual)
    } else if (custom.notify) {
      const notify = custom.phase === 'error' ? toast.error : toast.info
      notify(customUpdateText(custom), { id: AUTOMATIC_UPDATE_TOAST_ID })
    }
  }
  if (status.automaticDownload && status.state === 'downloading') {
    if (!previous.automaticDownload || previous.state !== 'downloading') {
      toast.info(
        translate('updates.automatic.downloading', 'Downloading Orca {{version}}…', {
          version: status.version
        }),
        { id: AUTOMATIC_UPDATE_TOAST_ID }
      )
    }
  } else if (status.automaticDownload && status.state === 'downloaded' && status.installing) {
    if (!previous.automaticDownload || previous.state !== 'downloaded' || !previous.installing) {
      toast.loading(
        translate('updates.automatic.installing', 'Installing Orca {{version}}…', {
          version: status.version
        }),
        {
          id: AUTOMATIC_UPDATE_TOAST_ID,
          description: translate('updates.automatic.restarting', 'Orca will restart automatically.')
        }
      )
    }
  } else if (previous.automaticDownload) {
    toast.dismiss(AUTOMATIC_UPDATE_TOAST_ID)
  }
}

/** Installs updater listeners in their historical snapshot-before-push order. */
export function registerUpdaterStatusIpcBridge(unsubs: (() => void)[]): void {
  // A new window can receive progress before its initial snapshot resolves.
  let receivedCustomStatus = false
  window.api.updater.getStatus().then((status) => {
    if (!receivedCustomStatus) {
      applyUpdaterStatus(status)
    }
  })

  unsubs.push(
    window.api.updater.onStatus((status) => {
      receivedCustomStatus ||= !!status.custom
      applyUpdaterStatus(status)
    })
  )
  unsubs.push(
    window.api.updater.onClearDismissal(() => {
      useAppStore.getState().clearDismissedUpdateVersion()
    })
  )
}
