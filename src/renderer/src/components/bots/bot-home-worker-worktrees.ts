import type { BotRef } from '@/lib/bot-hosts'
import { getBotWorkerWorktrees } from '../../../../shared/bots/bot-homes'
import type { FolderWorkspace } from '../../../../shared/folder-workspaces/folder-workspace-types'
import type { Worktree } from '../../../../shared/worktree/types'

const NO_ROWS: readonly Worktree[] = []

/** Each home's root workers, in `homes` order; `installationIds` lines up with `homes`. */
export function getWorkersByBotHome(
  homes: readonly { home: FolderWorkspace; bot: BotRef | null }[],
  childrenByParent: ReadonlyMap<string, readonly Worktree[]>,
  stampedRows: readonly Worktree[],
  installationIds: readonly (string | undefined)[]
): Worktree[][] {
  // Only narrows the scan: the same bot id can exist on two hosts, so the owner match still decides.
  const rowsByBotId = new Map<string, Worktree[]>()
  for (const row of stampedRows) {
    if (!row.botOwner) {
      continue
    }
    const rows = rowsByBotId.get(row.botOwner.botId)
    if (rows) {
      rows.push(row)
    } else {
      rowsByBotId.set(row.botOwner.botId, [row])
    }
  }
  return homes.map(
    ({ home, bot }, index) =>
      getBotWorkerWorktrees(
        home,
        childrenByParent,
        bot
          ? {
              rows: rowsByBotId.get(bot.id) ?? NO_ROWS,
              owner: {
                botId: bot.id,
                hostId: bot.hostId,
                installationId: installationIds[index] || undefined
              }
            }
          : undefined
      ).childWorktrees
  )
}
