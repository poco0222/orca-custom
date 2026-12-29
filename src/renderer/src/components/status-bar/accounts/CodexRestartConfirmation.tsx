import React from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { formatCodexBulkConfirmationDetail } from '@/components/terminal-pane/account-restart/codex-bulk-restart-execution'
import type { FrozenCodexBulkRestartSnapshot } from '@/components/terminal-pane/account-restart/codex-bulk-restart-scope'
import { useTranslate } from '@/i18n/use-translate'
import { STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS } from '../composition/status-bar-context-menu-policy'

export function CodexRestartConfirmation({
  snapshot,
  confirming,
  onCancel,
  onConfirm
}: {
  snapshot: FrozenCodexBulkRestartSnapshot | null
  confirming: boolean
  onCancel: () => void
  onConfirm: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const count = snapshot?.candidates.length ?? 0
  return (
    <Dialog open={snapshot !== null} onOpenChange={(open) => !open && onCancel()}>
      {snapshot ? (
        // Above the account switcher menu (z-[70]), like the reset confirmation.
        <DialogContent
          className="z-[80] sm:max-w-[420px]"
          overlayClassName="z-[80]"
          initialFocus="cancel"
          {...STATUS_BAR_CONTEXT_MENU_EXEMPT_PROPS}
        >
          <DialogHeader>
            <DialogTitle>
              {t('terminal.codexRestart.confirmTitle', 'Restart {{count}} Codex sessions?', {
                count,
                defaultValue_one: 'Restart {{count}} Codex session?'
              })}
            </DialogTitle>
            <DialogDescription aria-live="polite">
              {formatCodexBulkConfirmationDetail(snapshot, t, true)}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" data-dialog-cancel="" onClick={onCancel}>
              {t('terminal.codexRestart.cancel', 'Cancel')}
            </Button>
            <Button
              disabled={confirming}
              onClick={(event) => {
                // A double click must not also accept a question the first click renewed.
                if (event.detail <= 1) {
                  onConfirm()
                }
              }}
            >
              {confirming ? <Loader2 className="size-4 animate-spin" /> : null}
              {count === 1
                ? t('auto.components.CodexRestartChip.c72a5fb234', 'Restart')
                : t('terminal.codexRestart.restartAllCount', 'Restart all ({{count}})', { count })}
            </Button>
          </DialogFooter>
        </DialogContent>
      ) : null}
    </Dialog>
  )
}
