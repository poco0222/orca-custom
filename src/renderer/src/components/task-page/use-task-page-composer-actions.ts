import type { TaskPageGlobalEffectsModel } from './use-task-page-global-effects'
export function useTaskPageComposerActions(model: TaskPageGlobalEffectsModel) {
  return { ...model, taskPageListChromeHidden: Boolean(model.dialogWorkItem) }
}
export type TaskPageComposerActionsModel = ReturnType<typeof useTaskPageComposerActions>
