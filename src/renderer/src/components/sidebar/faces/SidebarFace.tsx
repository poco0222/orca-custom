import React from 'react'
import { BLOCKS_AVATARS, BlocksAvatar } from '@winkfold/avatars/blocks'
import { DOODLES_AVATARS, DoodlesAvatar } from '@winkfold/avatars/doodles'
import { STAMPS_AVATARS, StampsAvatar } from '@winkfold/avatars/stamps'
import '@winkfold/avatars/styles/blocks.css'
import '@winkfold/avatars/styles/doodles.css'
import '@winkfold/avatars/styles/stamps.css'
import { useMediaQuery } from '@/hooks/use-media-query'
import type { FaceKind } from './face-index'

const PACKS = {
  project: { Avatar: BlocksAvatar, pool: BLOCKS_AVATARS },
  workspace: { Avatar: DoodlesAvatar, pool: DOODLES_AVATARS },
  bot: { Avatar: StampsAvatar, pool: STAMPS_AVATARS }
} as const

export type SidebarFaceProps = {
  kind: FaceKind
  index: number
  size: number
  shape: 'circle' | 'squircle'
  live: boolean
}

/** A decorative Winkfold face: never focusable or clickable; it moves only while its row is live. */
export const SidebarFace = React.memo(function SidebarFace({
  kind,
  index,
  size,
  shape,
  live
}: SidebarFaceProps): React.JSX.Element {
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const { Avatar, pool } = PACKS[kind]
  const avatar = pool[((Math.trunc(index) % pool.length) + pool.length) % pool.length].id
  return (
    <Avatar
      avatar={avatar}
      size={size}
      shape={shape}
      motion={live && !reduced ? 'auto' : 'off'}
      interactive={false}
      embedStyles={false}
      title={false}
      aria-hidden
      data-sidebar-face={kind}
      data-sidebar-face-live={live ? '' : undefined}
      className="pointer-events-none shrink-0"
    />
  )
})
