import { useEffect } from 'react'
import { getSmartWorkspaceNameModes } from './smart-workspace-localized-options'
import {
  SEARCH_DEBOUNCE_MS,
  type NormalizedWorkItemSourceSearchProps
} from '../name-field/smart-workspace-name-field-model'
import type { useWorkItemSourceState } from './use-work-item-source-state'
import { useTranslate } from '../../../i18n/use-translate'

export function useSmartWorkspaceFieldAvailability(
  props: NormalizedWorkItemSourceSearchProps,
  state: ReturnType<typeof useWorkItemSourceState>
) {
  const t = useTranslate()
  const { textOnly, repoBackedSourcesDisabled, branchesEnabled, value } = props
  const { mode: storedMode, setMode, setDebouncedQuery } = state
  const availableModes = getSmartWorkspaceNameModes(t).filter((item) => {
    if (textOnly) {
      return item.id === 'text'
    }
    if (item.id === 'github') {
      return !repoBackedSourcesDisabled
    }
    if (item.id === 'branches') {
      return branchesEnabled && !repoBackedSourcesDisabled
    }
    return item.id !== 'text' || props.typedTextEnabled === true
  })
  const mode = availableModes.some((item) => item.id === storedMode)
    ? storedMode
    : (availableModes[0]?.id ?? 'text')
  useEffect(() => {
    if (storedMode !== mode) {
      setMode(mode)
    }
  }, [storedMode, setMode, mode])

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(value), SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [setDebouncedQuery, value])

  return { mode, availableModes }
}
