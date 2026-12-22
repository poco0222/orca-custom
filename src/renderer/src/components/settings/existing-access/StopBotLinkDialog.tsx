import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '../../ui/dialog'

/** Confirms stopping one published bot link. `onStop` resolves to an error line, or null once done. */
export function StopBotLinkDialog({
  name,
  onStop,
  onCancel,
  returnFocusTo
}: {
  name: string
  onStop: () => Promise<string | null>
  onCancel: () => void
  returnFocusTo: () => HTMLElement | null
}): React.JSX.Element {
  const t = useTranslate()
  const mountedRef = useMountedRef()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const confirm = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const failure = await onStop()
    if (mountedRef.current) {
      setBusy(false)
      setError(failure)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onCancel()}>
      <DialogContent
        showCloseButton={false}
        className="sm:max-w-[440px]"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          returnFocusTo()?.focus()
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('bots.share.stopTitle', 'Stop sharing {{name}}?', { name })}</DialogTitle>
          <DialogDescription>
            {t('bots.share.stopDescription', 'The link stops working.')}
          </DialogDescription>
        </DialogHeader>
        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
            {t('bots.share.cancel', 'Cancel')}
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={busy}
            onClick={() => void confirm()}
          >
            {busy ? <Loader2 className="animate-spin" /> : null}
            {t('bots.share.stopSharing', 'Stop sharing')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
