import type { BotRef } from '@/lib/bot-hosts'
import { getBotWorkerWorktrees } from '../../../../shared/bots/bot-homes'
import type { FolderWorkspace } from '../../../../shared/folder-workspaces/folder-workspace-types'
import type { Worktree } from '../../../../shared/worktree/types'

const NO_ROWS: readonly Worktree[] = []

/** Owner keys join ids with NUL, which an id may contain: equal keys only share the text after the last one. */
function botIdBucket(botId: string): string {
  // The owner match stringifies too, so a malformed id must not throw here.
  const id = String(botId)
  return id.slice(id.lastIndexOf('\0') + 1)
}

/** Each home's root workers, in `homes` order; `installationIds` lines up with `homes`. */
export function getWorkersByBotHome(
  homes: readonly { home: FolderWorkspace; bot: BotRef | null }[],
  childrenByParent: ReadonlyMap<string, readonly Worktree[]>,
  stampedRows: readonly Worktree[],
  installationIds: readonly (string | undefined)[]
): Worktree[][] {
  // Only narrows the scan: the same bot id can exist on two hosts, so the owner match still decides.
  const rowsByBucket = new Map<string, Worktree[]>()
  for (const row of stampedRows) {
    if (!row.botOwner) {
      continue
    }
    const bucket = botIdBucket(row.botOwner.botId)
    const rows = rowsByBucket.get(bucket)
    if (rows) {
      rows.push(row)
    } else {
      rowsByBucket.set(bucket, [row])
    }
  }
  return homes.map(
    ({ home, bot }, index) =>
      getBotWorkerWorktrees(
        home,
        childrenByParent,
        bot
          ? {
              rows: rowsByBucket.get(botIdBucket(bot.id)) ?? NO_ROWS,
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
