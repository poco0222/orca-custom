import type { TaskPageSourceAvailabilityModel } from './use-task-page-source-availability'
import { useRef, useState } from 'react'
export function useTaskPageProviderState(model: TaskPageSourceAvailabilityModel) {
  const taskResumeAppliedRef = useRef(false)
  const githubSearchPersistReadyRef = useRef(false)
  const [taskResumeApplied, setTaskResumeApplied] = useState(false)
  const [githubMode, setGithubMode] = useState<'items' | 'project'>('items')
  return {
    ...model,
    taskResumeAppliedRef,
    githubSearchPersistReadyRef,
    taskResumeApplied,
    setTaskResumeApplied,
    githubMode,
    setGithubMode
  }
}
export type TaskPageProviderStateModel = ReturnType<typeof useTaskPageProviderState>
