import React, { useState } from 'react'
import { LazyAddConnectorDialog } from './lazy-bot-dialogs'
import { startConnectorSetup } from './start-connector-setup'
import type { Bot } from '../../../../shared/bot-types'

/** Add a connector: `trigger` opens the connector list, and a pick continues in its setup. */
export function AddConnectorButton({
  bot,
  trigger
}: {
  bot: Bot
  trigger: (open: () => void) => React.ReactNode
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <>
      {trigger(() => setOpen(true))}
      {open ? (
        <LazyAddConnectorDialog
          bot={bot}
          open={open}
          onOpenChange={setOpen}
          onAdd={(connector) => {
            setOpen(false)
            startConnectorSetup(bot, connector)
          }}
        />
      ) : null}
    </>
  )
}
