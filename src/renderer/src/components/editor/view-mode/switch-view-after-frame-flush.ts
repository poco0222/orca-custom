import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store/index'
import { runAfterEditorFramesFlush } from '../save/flush/editor-pending-flush'

/** Leaving a custom editor unmounts its frame, so a frame still owing edits stays until the user gives them up. */
export function switchViewAfterFrameFlush(fileId: string, applySwitch: () => void): void {
  const toastId = `editor-view-switch-blocked:${fileId}`
  runAfterEditorFramesFlush(useAppStore.getState(), [fileId], (_deferred, flushed) => {
    if (flushed) {
      toast.dismiss(toastId)
      applySwitch()
      return
    }
    toast.error(
      translate(
        'auto.components.editor.PluginCustomEditorFrame.switchBlocked',
        "This editor hasn't handed over its latest changes, so Orca kept it open."
      ),
      {
        id: toastId,
        action: {
          label: translate(
            'auto.components.editor.PluginCustomEditorFrame.switchAnyway',
            'Switch without them'
          ),
          onClick: () => {
            if (useAppStore.getState().openFiles.some((file) => file.id === fileId)) {
              applySwitch()
            }
          }
        }
      }
    )
  })
}
