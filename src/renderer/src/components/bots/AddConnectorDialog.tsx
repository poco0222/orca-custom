// Add apps to <bot>: every app the bot can be given, in one wide dialog filtered by chips. Add opens
// the app's setup: GitHub's own dialog, Webhooks, or an app by URL.
import React, { useState } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { BotAppsCatalog, type BotAppsStep } from './apps/BotAppsCatalog'
import type { Bot } from '../../../../shared/bot-types'
import { type BotConnectorId, manageConnectors } from './bot-connector-descriptions'

export {
  connectorDescription,
  manageConnectors,
  type BotConnectorId
} from './bot-connector-descriptions'

export function AddConnectorDialog({
  bot,
  open,
  onOpenChange,
  onAdd
}: {
  bot: Bot
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdd: (connector: BotConnectorId) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [step, setStep] = useState<BotAppsStep | null>(null)
  const title = t('bots.apps.addAppsTitle', 'Add apps to {{bot}}', { bot: bot.name })
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) {
          setStep(null)
        }
      }}
    >
      <DialogContent
        size="flush"
        showCloseButton={false}
        aria-describedby={undefined}
        data-step={step !== null}
        className="flex h-175 max-h-[calc(100vh-4rem)] flex-col overflow-hidden sm:max-w-[min(57.5rem,calc(100vw-4rem))] data-[step=true]:h-auto data-[step=true]:sm:max-w-115"
      >
        {step !== null ? <DialogTitle className="sr-only">{title}</DialogTitle> : null}
        {open ? (
          <BotAppsCatalog
            bot={bot}
            title={title}
            onOpenChange={(next) => {
              onOpenChange(next)
              if (!next) {
                setStep(null)
              }
            }}
            onManage={() => {
              onOpenChange(false)
              setStep(null)
              manageConnectors(bot)
            }}
            onAdd={onAdd}
            step={step}
            setStep={setStep}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
