import type { ComposerModel } from '../composer-model'

type SourceIdentityActionsInput = Pick<
  ComposerModel,
  | 'applyLinkedWorkItem'
  | 'branchAutoNameRef'
  | 'branchIntent'
  | 'branchNameOverride'
  | 'branchNameOverridePreservesNameEdits'
  | 'forkPushWarning'
  | 'lastAutoNameRef'
  | 'linkedWorkItem'
  | 'name'
  | 'pushTarget'
  | 'setBranchNameOverride'
  | 'setBranchIntent'
  | 'setBranchNameOverridePreservesNameEdits'
  | 'setCreateError'
  | 'setForkPushWarning'
  | 'setLinkDebouncedQuery'
  | 'setLinkDirectItem'
  | 'setLinkPopoverOpen'
  | 'setLinkQuery'
  | 'setLinkedIssue'
  | 'setLinkedPR'
  | 'setLinkedTaskSourceContext'
  | 'setLinkedWorkItem'
  | 'setName'
  | 'setPushTarget'
  | 'setReuseSelectedBranch'
  | 'smartSourceSelectionRef'
>

import { useCallback } from 'react'
import type { GitHubWorkItem } from '../../../../../shared/github/work-items/work-item-types'
import { isLinearLinkedWorkItem } from '@/lib/work-items/linear/linear-linked-work-item'
import { resolveComposerManualBranchNameChange } from '../../../../../shared/new-workspace/composer-branch-selection'

export function useSourceIdentityActions(input: SourceIdentityActionsInput) {
  const {
    applyLinkedWorkItem,
    branchAutoNameRef,
    branchIntent,
    branchNameOverride,
    branchNameOverridePreservesNameEdits,
    forkPushWarning,
    lastAutoNameRef,
    linkedWorkItem,
    name,
    pushTarget,
    setBranchNameOverride,
    setBranchIntent,
    setBranchNameOverridePreservesNameEdits,
    setCreateError,
    setForkPushWarning,
    setLinkDebouncedQuery,
    setLinkDirectItem,
    setLinkPopoverOpen,
    setLinkQuery,
    setLinkedIssue,
    setLinkedPR,
    setLinkedTaskSourceContext,
    setLinkedWorkItem,
    setName,
    setPushTarget,
    setReuseSelectedBranch,
    smartSourceSelectionRef
  } = input

  const handleSelectLinkedItem = useCallback(
    (item: GitHubWorkItem): void => {
      smartSourceSelectionRef.current = null
      applyLinkedWorkItem(item)
      setLinkPopoverOpen(false)
      setLinkQuery('')
      setLinkDebouncedQuery('')
      setLinkDirectItem(null)
    },
    [
      applyLinkedWorkItem,
      setLinkDebouncedQuery,
      setLinkDirectItem,
      setLinkPopoverOpen,
      setLinkQuery,
      smartSourceSelectionRef
    ]
  )

  const handleLinkPopoverChange = useCallback(
    (open: boolean): void => {
      setLinkPopoverOpen(open)
      if (!open) {
        setLinkQuery('')
        setLinkDebouncedQuery('')
        setLinkDirectItem(null)
      }
    },
    [setLinkDebouncedQuery, setLinkDirectItem, setLinkPopoverOpen, setLinkQuery]
  )

  const handleRemoveLinkedWorkItem = useCallback((): void => {
    smartSourceSelectionRef.current = null
    const removedLinearItem = isLinearLinkedWorkItem(linkedWorkItem)
    setLinkedWorkItem(null)
    setLinkedTaskSourceContext(null)
    setLinkedIssue('')
    setLinkedPR(null)
    setForkPushWarning(null)
    if (name === lastAutoNameRef.current) {
      lastAutoNameRef.current = ''
    }
    if (removedLinearItem) {
      // Unlinking a Linear issue must also release its source-owned branch override.
      setBranchNameOverride(undefined)
      setBranchNameOverridePreservesNameEdits(false)
      branchAutoNameRef.current = ''
    }
  }, [
    linkedWorkItem,
    name,
    branchAutoNameRef,
    lastAutoNameRef,
    setBranchNameOverride,
    setBranchNameOverridePreservesNameEdits,
    setForkPushWarning,
    setLinkedIssue,
    setLinkedPR,
    setLinkedTaskSourceContext,
    setLinkedWorkItem,
    smartSourceSelectionRef
  ])

  const handleNameValueChange = useCallback(
    (nextName: string): void => {
      if (nextName !== name && smartSourceSelectionRef.current?.kind === 'github-submit-lookup') {
        smartSourceSelectionRef.current = null
      }
      // Manual edits stop source-driven renaming until cleared.
      if (!nextName.trim()) {
        lastAutoNameRef.current = ''
      } else if (name !== lastAutoNameRef.current) {
        lastAutoNameRef.current = ''
      }
      if (
        branchNameOverride &&
        !branchNameOverridePreservesNameEdits &&
        nextName !== branchAutoNameRef.current
      ) {
        setBranchNameOverride(undefined)
        branchAutoNameRef.current = ''
      }
      setName(nextName)
      setCreateError(null)
    },
    [
      branchNameOverride,
      branchNameOverridePreservesNameEdits,
      name,
      branchAutoNameRef,
      lastAutoNameRef,
      setBranchNameOverride,
      setCreateError,
      setName,
      smartSourceSelectionRef
    ]
  )

  const handleBranchNameOverrideChange = useCallback(
    (value: string | undefined): void => {
      if (smartSourceSelectionRef.current?.kind === 'github-submit-lookup') {
        smartSourceSelectionRef.current = null
      }
      const next = resolveComposerManualBranchNameChange({
        value,
        pushTarget,
        forkPushWarning
      })
      setBranchNameOverride(next.branchNameOverride)
      if (branchIntent === 'create-new') {
        setBranchIntent('create-new')
      }
      setBranchNameOverridePreservesNameEdits(Boolean(next.branchNameOverride))
      setPushTarget(next.pushTarget)
      setForkPushWarning(next.forkPushWarning)
      setReuseSelectedBranch(false)
      branchAutoNameRef.current = ''
    },
    [
      forkPushWarning,
      pushTarget,
      branchAutoNameRef,
      branchIntent,
      setBranchNameOverride,
      setBranchIntent,
      setBranchNameOverridePreservesNameEdits,
      setForkPushWarning,
      setPushTarget,
      setReuseSelectedBranch,
      smartSourceSelectionRef
    ]
  )

  return {
    handleSelectLinkedItem,
    handleLinkPopoverChange,
    handleRemoveLinkedWorkItem,
    handleNameValueChange,
    handleBranchNameOverrideChange
  }
}
