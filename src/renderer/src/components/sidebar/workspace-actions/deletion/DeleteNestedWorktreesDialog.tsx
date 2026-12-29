import { useMemo, useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { DialogCancel } from '@/components/ui/dialog-parts'
import { getIndexedAllWorktrees } from '@/store/slices/worktrees/listing/worktree-catalog-index'
import { getWorktreeOnHostFromState } from '@/store/workspaces/selection/worktree-on-host-selector'
import { isPathInsideOrEqual } from '../../../../../../shared/file-access/cross-platform-path'
import { RemovalUnsavedFilesNotice } from './RemovalUnsavedFilesNotice'
import { confirmUnsavedDiscard } from '@/store/slices/worktrees/teardown/removed-workspace-unsaved-files'
import { useAppStore } from '@/store'
import { previewNestedWorktreeRemoval } from '@/store/slices/worktrees/teardown/preview-nested-worktree-removal'
import { useTranslate } from '@/i18n/use-translate'
import { getRepoIdFromWorktreeId } from '../../../../../../shared/worktree/id'
import type { GitWorktreeInfo } from '../../../../../../shared/worktree/types'
import { toWorktreeRemovalTarget } from '../../../../../../shared/worktree/removal/removal'
import {
  findWorktreeCopy,
  isSameCheckout,
  isStillConfirmed,
  matchConfirmedWorktree,
  pinWorktree,
  type ConfirmedWorktree
} from '../confirmed-worktree'
import { abandonChangedRemoval, guardConfirmedRemoval } from './confirmed-removal-dispatch'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { leaveActiveWorktreeBeingDeleted } from '@/lib/workspace/activation/active-worktree-removal-successor'
import { runWithFinally } from '@/lib/run-with-finally'

type NestedDeleteReview = {
  worktrees: GitWorktreeInfo[]
  parent: ConfirmedWorktree
  /** Each listed nested copy when the user was shown the plan; undefined when none was listed. */
  nested: { id: string; copy: ConfirmedWorktree | undefined }[]
}

export function DeleteNestedWorktreesDialog({
  confirmed,
  worktreeName,
  onDeleted,
  dismissToast
}: {
  confirmed: ConfirmedWorktree
  worktreeName: string
  onDeleted?: () => void
  dismissToast: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [open, setOpen] = useState(false)
  const target = useMemo(() => toWorktreeRemovalTarget(confirmed), [confirmed])
  const [plan, setPlan] = useState<NestedDeleteReview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const request = useRef(0)
  const worktreesByRepo = useAppStore((s) => (open ? selectWorktreesByRepo(s) : null))
  // Nested worktrees must share the parent’s host and lie inside its folder.
  const unsavedTargets = useMemo(() => {
    const hostId = target.executionHostId ?? undefined
    const rows = worktreesByRepo ? getIndexedAllWorktrees(worktreesByRepo) : []
    const parent = rows.find((row) => row.id === target.id && (!hostId || row.hostId === hostId))
    return parent
      ? rows
          .filter(
            (row) =>
              (!hostId || row.hostId === hostId) && isPathInsideOrEqual(parent.path, row.path)
          )
          .map((row) => ({ id: row.id, hostId: row.hostId }))
      : [{ id: target.id, hostId }]
  }, [target, worktreesByRepo])

  const findNestedCopy = (worktreeId: string): ConfirmedWorktree | undefined =>
    findWorktreeCopy(useAppStore.getState(), worktreeId, confirmed.hostId)

  const isReviewCurrent = (shown: NestedDeleteReview): boolean =>
    isStillConfirmed(useAppStore.getState(), shown.parent) &&
    shown.nested.every(({ id, copy }) => {
      const current = findNestedCopy(id)
      return copy && current ? isSameCheckout(copy, current) : copy === current
    })

  const abandonReview = (): void => {
    ++request.current
    setOpen(false)
    setPlan(null)
    abandonChangedRemoval(confirmed)
  }

  const review = async (): Promise<void> => {
    const match = matchConfirmedWorktree(useAppStore.getState(), confirmed)
    if (match.kind === 'replaced' || match.kind === 'missing') {
      dismissToast()
      abandonReview()
      return
    }
    // The review is a fresh confirmation, so it pins an unstamped row as it is listed now.
    const parent = match.kind === 'unproven' ? pinWorktree(match.current) : confirmed
    const generation = ++request.current
    setOpen(true)
    setPlan(null)
    setError(null)
    try {
      const result = await previewNestedWorktreeRemoval(
        target,
        t(
          'auto.components.sidebar.DeleteNestedWorktreesDialog.unsupportedHost',
          'This host does not support nested worktree deletion.'
        )
      )
      if (generation === request.current) {
        const repoId = getRepoIdFromWorktreeId(target.id)
        const shown: NestedDeleteReview = {
          worktrees: result,
          parent,
          nested: result.slice(0, -1).map((item) => {
            const id = `${repoId}::${item.path}`
            return { id, copy: findNestedCopy(id) }
          })
        }
        if (isReviewCurrent(shown)) {
          setPlan(shown)
        } else {
          abandonReview()
        }
      }
    } catch (failure) {
      if (generation === request.current) {
        setError(failure instanceof Error ? failure.message : String(failure))
      }
    }
  }

  const remove = async (): Promise<void> => {
    if (!plan || deleting) {
      return
    }
    if (!isReviewCurrent(plan)) {
      abandonReview()
      return
    }
    const dispatch = guardConfirmedRemoval(() => isReviewCurrent(plan))
    const confirmedDiscards = confirmUnsavedDiscard(useAppStore.getState, unsavedTargets)
    setDeleting(true)
    setOpen(false)
    setError(null)
    const state = useAppStore.getState()
    const nestedRows = plan.nested.flatMap(({ id }) => {
      const row = getWorktreeOnHostFromState(state, id, confirmed.hostId)
      return row ? [row] : []
    })
    state.markWorktreesDeleting(nestedRows)
    let refreshAfterRemoval = true
    await runWithFinally(
      async () => {
        try {
          const removal = state.removeWorktree(target, true, {
            approvedNestedWorktrees: plan.worktrees,
            confirmedDiscards,
            assertBeforeDispatch: dispatch.assertBeforeDispatch
          })
          // Leave once the parent is marked deleting too, so neither it nor a nested row becomes the successor.
          leaveActiveWorktreeBeingDeleted([
            ...nestedRows,
            { id: target.id, hostId: target.executionHostId ?? undefined }
          ])
          const result = await removal
          if (!result.ok) {
            if (dispatch.refused()) {
              abandonReview()
              return
            }
            setPlan(null)
            toast.error(
              t(
                'auto.components.sidebar.delete.worktree.flow.ae57cbf6e4',
                'Failed to delete workspace'
              ),
              {
                description: result.error
              }
            )
            return
          }
          dismissToast()
          if (result.replacementCheckoutAtPath) {
            refreshAfterRemoval = false
            return
          }
          onDeleted?.()
        } catch (failure) {
          setPlan(null)
          toast.error(
            t(
              'auto.components.sidebar.delete.worktree.flow.ae57cbf6e4',
              'Failed to delete workspace'
            ),
            {
              description: failure instanceof Error ? failure.message : String(failure)
            }
          )
        }
      },
      async () => {
        if (refreshAfterRemoval) {
          try {
            await useAppStore.getState().fetchAllWorktrees()
          } catch (failure) {
            toast.error(
              t('worktree.nestedRemoval.refreshFailed', 'Could not refresh the workspace list'),
              {
                description: failure instanceof Error ? failure.message : String(failure)
              }
            )
          }
        }
        for (const row of nestedRows) {
          useAppStore.getState().clearWorktreeDeleteState(row.id, row.hostId)
        }
        setDeleting(false)
      }
    )
  }

  return (
    <>
      <Button
        type="button"
        variant="destructive"
        size="sm"
        disabled={deleting}
        onClick={() => void review()}
      >
        {deleting ? <LoaderCircle className="size-4 animate-spin" /> : null}
        {deleting
          ? t('worktree.nestedRemoval.deleting', 'Deleting…')
          : t('worktree.delete.allVerb', 'Delete all')}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (deleting) {
            return
          }
          ++request.current
          setOpen(next)
        }}
      >
        <DialogContent
          size="list"
          surface="security"
          scrollable
          initialFocus="cancel"
          showCloseButton={!deleting}
        >
          <DialogHeader>
            <DialogTitle>{t('common.delete', 'Delete')}</DialogTitle>
            <DialogDescription>
              {t(
                'worktree.nestedRemoval.description',
                'This permanently deletes "{{name}}", every nested worktree listed below, and all files inside them, including uncommitted changes. Their terminals and agents will be stopped.',
                { name: worktreeName }
              )}
            </DialogDescription>
          </DialogHeader>
          {plan ? (
            <ul className="scrollbar-sleek max-h-48 space-y-1 overflow-y-auto rounded-md border border-border/70 bg-muted/35 px-3 py-2 text-xs">
              {plan.worktrees.map((item) => (
                <li
                  key={item.path}
                  className="min-w-0 border-b border-border/50 py-1 last:border-0"
                >
                  <div className="break-all font-medium text-foreground">
                    {item.branch.replace(/^refs\/heads\//, '') ||
                      t('worktree.nestedRemoval.detached', 'Detached HEAD')}
                  </div>
                  <div className="mt-0.5 break-all text-muted-foreground">{item.path}</div>
                </li>
              ))}
            </ul>
          ) : !error ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" />
              {t('worktree.nestedRemoval.loading', 'Checking nested worktrees…')}
            </p>
          ) : null}
          <RemovalUnsavedFilesNotice targets={unsavedTargets} enabled={open} />
          {error ? (
            <p role="alert" className="break-all text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <DialogCancel disabled={deleting}>
              {t('worktree.nestedRemoval.cancel', 'Cancel')}
            </DialogCancel>
            {error && !plan ? (
              <Button variant="outline" onClick={() => void review()}>
                {t('worktree.nestedRemoval.retry', 'Review again')}
              </Button>
            ) : (
              <Button
                variant="destructive"
                disabled={!plan || deleting}
                onClick={() => void remove()}
              >
                {deleting ? <LoaderCircle className="size-4 animate-spin" /> : null}
                {deleting
                  ? t('worktree.nestedRemoval.deleting', 'Deleting…')
                  : t('common.delete', 'Delete')}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
