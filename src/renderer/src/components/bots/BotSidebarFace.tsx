import React, { createContext, useContext, useMemo } from 'react'
import { SidebarFace } from '@/components/sidebar/faces/SidebarFace'
import { faceIndex, faceIndexes } from '@/components/sidebar/faces/face-index'
import { cn } from '@/lib/class-names'
import type { Bot } from '../../../../shared/bot-types'
import type { BotOnHost } from '@/lib/bot-hosts'
import { BotAvatar, BotPictureGeneratingVeil } from './BotAvatar'
import { useBotPictureGenerating } from './avatar-generation-requests'
import { botSidebarEntryKey } from './bot-sidebar-entry-keys'
import { botSidebarLiveFaceKeys, botTakesSidebarFace } from './bot-sidebar-face-model'

type BotSidebarFaces = {
  indexes: ReadonlyMap<string, number>
  live: ReadonlySet<string>
}

// Set only around the sidebar's Bots section: settings, sharing and dialogs keep the bot's own tile.
const BotSidebarFacesContext = createContext<BotSidebarFaces | null>(null)

/** Gives the Bots section's pictures their faces: indexed over every bot this window knows, filters
 *  aside, in creation order, so a face never moves when a filter, search or pop-out hides another. */
export function BotFacesScope({
  bots,
  facts,
  hidden,
  body
}: {
  bots: readonly Pick<Bot, 'hostId' | 'id' | 'createdAt'>[]
  facts: Parameters<typeof botSidebarLiveFaceKeys>[0]
  /** Popped-out bots: their marker rows hold still. */
  hidden: ReadonlySet<string>
  body: React.ReactNode
}): React.JSX.Element {
  const indexes = useMemo(
    () =>
      faceIndexes(
        'bot',
        bots.map((bot) => ({ id: botSidebarEntryKey(bot), time: bot.createdAt }))
      ),
    [bots]
  )
  const live = useMemo(() => botSidebarLiveFaceKeys(facts, hidden), [facts, hidden])
  const value = useMemo(() => ({ indexes, live }), [indexes, live])
  return <BotSidebarFacesContext.Provider value={value}>{body}</BotSidebarFacesContext.Provider>
}

type FaceBot = Pick<Bot, 'id' | 'name' | 'avatar' | 'avatarColor' | 'avatarOutfit'> & BotOnHost

/** A bot's picture in the sidebar: its Stamps face while it has no picture of its own, else its tile. */
export function BotSidebarFace({
  bot,
  size,
  shape,
  className,
  style
}: {
  bot: FaceBot
  size: number
  shape: 'circle' | 'squircle'
  /** The tile's classes when it keeps its own picture; the face takes only its size and rounding. */
  className?: string
  style?: React.CSSProperties
}): React.JSX.Element {
  const faces = useContext(BotSidebarFacesContext)
  if (!faces || !botTakesSidebarFace(bot)) {
    return <BotAvatar bot={bot} className={className} style={style} />
  }
  const key = botSidebarEntryKey(bot)
  return (
    <BotSidebarFaceTile
      bot={bot}
      index={faces.indexes.get(key) ?? faceIndex('bot', key)}
      live={faces.live.has(key)}
      size={size}
      shape={shape}
      className={className}
      style={style}
    />
  )
}

function BotSidebarFaceTile({
  bot,
  index,
  live,
  size,
  shape,
  className,
  style
}: {
  bot: FaceBot
  index: number
  live: boolean
  size: number
  shape: 'circle' | 'squircle'
  className?: string
  style?: React.CSSProperties
}): React.JSX.Element {
  const generating = useBotPictureGenerating(bot)
  return (
    <span
      aria-hidden
      style={style}
      className={cn(
        'relative flex shrink-0 items-center justify-center overflow-hidden',
        className,
        'border-0 bg-transparent'
      )}
    >
      <SidebarFace kind="bot" index={index} size={size} shape={shape} live={live} />
      {generating ? <BotPictureGeneratingVeil /> : null}
    </span>
  )
}
