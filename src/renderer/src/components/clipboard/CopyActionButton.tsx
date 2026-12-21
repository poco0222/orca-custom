import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { InPlaceFeedbackLabel } from '@/components/feedback/InPlaceFeedbackLabel'
import { useStatusAnnouncement } from '@/hooks/use-status-announcement'
import { useTranslate } from '@/i18n/use-translate'

type Props = Pick<
  React.ComponentProps<typeof Button>,
  'variant' | 'size' | 'disabled' | 'aria-label'
> & {
  children: string
  copy: () => Promise<boolean>
}

/** For host-managed copies. The action owns the clipboard contents, errors and safety warnings. */
export function CopyActionButton({ copy, children, disabled, ...props }: Props): React.JSX.Element {
  const t = useTranslate()
  const [pending, setPending] = useState(false)
  const { announce, clear, message, statusRegion } = useStatusAnnouncement(1500)
  const copiedLabel = t('auto.components.editor.CheckRunCopyButton.copied', 'Copied')

  const handleCopy = async (): Promise<void> => {
    clear()
    setPending(true)
    // Why: callers report their own failures; an unexpected throw must not leave an unhandled rejection.
    const copied = await copy()
      .catch((error: unknown) => {
        console.error('Copy action failed:', error)
        return false
      })
      .finally(() => setPending(false))
    if (copied) {
      announce(copiedLabel)
    }
  }

  return (
    <>
      <Button
        type="button"
        {...props}
        disabled={disabled || pending}
        onClick={() => void handleCopy()}
      >
        <InPlaceFeedbackLabel
          done={Boolean(message)}
          doneLabel={copiedLabel}
          muted={props.variant === 'ghost' || props.variant === 'ghost-muted'}
        >
          {children}
        </InPlaceFeedbackLabel>
      </Button>
      {statusRegion}
    </>
  )
}
