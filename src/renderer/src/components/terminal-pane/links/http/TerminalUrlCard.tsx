import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Globe, ShieldAlert } from 'lucide-react'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStateView } from '@/store/retained-views/app-state-view'
import { readRepoSlugCache, repoSlugCacheKey } from '@/lib/workspace/catalog/repo-slug-cache'
import { NativeChatLinkPeekProvider } from '@/components/native-chat/links/previews/native-chat-link-peek-context'
import { useUrlPeekBody } from '@/components/native-chat/links/previews/use-url-peek-body'
import { CARD_OFFSET, WINDOW_MARGIN } from '@/components/native-chat/links/previews/link-peek-side'
import { repoUpstreamIdentityKey } from '../../../../../../shared/github/repositories/repository-identity-key'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { TerminalUrlPreview } from './terminal-url-hover'
import {
  githubOwnerKeyFromIdentityKey,
  terminalUrlPreviewPolicy,
  type TerminalUrlLocalReason,
  type TerminalUrlPreviewPolicy
} from './terminal-url-preview-policy'

/** Owners of the user's own repos, from slugs already resolved; never starts a lookup. */
function knownGitHubOwners(repos: readonly Repo[]): Set<string> {
  const owners = new Set<string>()
  for (const repo of repos) {
    const cacheKey = repoSlugCacheKey(repo)
    const cached = cacheKey ? readRepoSlugCache(cacheKey) : null
    if (!cached?.hit || !cached.value) {
      continue
    }
    owners.add(githubOwnerKeyFromIdentityKey(cached.value))
    const upstream = repoUpstreamIdentityKey(repo, cached.value)
    if (upstream) {
      owners.add(githubOwnerKeyFromIdentityKey(upstream))
    }
  }
  return owners
}

export default function TerminalUrlCard({
  preview,
  worktreeId
}: {
  preview: TerminalUrlPreview
  worktreeId: string
}): React.ReactNode {
  const [requested, setRequested] = useState(false)
  const view = useAppStateView()
  // Classified once per hover from local state only; no provider mounts before this says so.
  const policy = useMemo<TerminalUrlPreviewPolicy>(() => {
    const owners = knownGitHubOwners(view.getState().repos)
    return terminalUrlPreviewPolicy(preview.href, {
      sourceKind: preview.sourceKind,
      isKnownOwner: (owner) => owners.has(owner)
    })
  }, [view, preview.href, preview.sourceKind])
  if (policy.kind === 'none') {
    return null
  }
  return (
    // One frame across the manual step, so the click that loads keeps the card and its focus.
    <CardFrame preview={preview} label={policy.kind === 'local' ? policy.display : preview.href}>
      {policy.kind === 'local' ? (
        <LocalNotice reason={policy.reason} display={policy.display} />
      ) : policy.kind === 'manual' && !requested ? (
        <ManualNotice
          display={policy.display}
          onLoad={() => {
            preview.contentRef.current?.focus({ preventScroll: true })
            setRequested(true)
          }}
        />
      ) : (
        <NativeChatLinkPeekProvider
          hostId={preview.hostId}
          fileLinkContext={{
            // Only GitHub-shaped URLs need the workspace's repo and remotes.
            worktreeId: policy.github ? worktreeId : undefined,
            runtimeEnvironmentId: preview.runtimeEnvironmentId
          }}
        >
          <PeekBody href={preview.href} />
        </NativeChatLinkPeekProvider>
      )}
    </CardFrame>
  )
}

function PeekBody({ href }: { href: string }): React.ReactNode {
  return useUrlPeekBody(href, { githubRouting: 'known' })
}

function LocalNotice({
  reason,
  display
}: {
  reason: TerminalUrlLocalReason
  display: string
}): React.JSX.Element {
  const t = useTranslate()
  const message =
    reason === 'private'
      ? t('components.terminal.urlPeek.private', 'Private network address. No preview is fetched.')
      : reason === 'unknownOwner'
        ? t(
            'components.terminal.urlPeek.unknownOwner',
            'Not one of your repositories. No preview is fetched.'
          )
        : t(
            'components.terminal.urlPeek.sensitive',
            'May carry a sign-in, token or one-time action. No preview is fetched.'
          )
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <ShieldAlert className="size-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 truncate" title={display}>
          {display}
        </span>
      </div>
      <div className="text-xs text-muted-foreground">{message}</div>
    </div>
  )
}

function ManualNotice({
  display,
  onLoad
}: {
  display: string
  onLoad: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
        <Globe className="size-3.5 shrink-0" aria-hidden />
        <span className="min-w-0 truncate" title={display}>
          {display}
        </span>
      </div>
      <div className="text-xs text-muted-foreground">
        {t(
          'components.terminal.urlPeek.sshManual',
          'This terminal runs over SSH. A preview would be fetched from this computer.'
        )}
      </div>
      <Button variant="outline" size="xs" className="self-start" onClick={onLoad}>
        {t('components.terminal.urlPeek.loadPreview', 'Load preview')}
      </Button>
    </div>
  )
}

function CardFrame({
  preview,
  label,
  children
}: {
  preview: TerminalUrlPreview
  label: string
  children: React.ReactNode
}): React.ReactNode {
  const { left, top, height, contentRef } = preview
  return (
    <HoverCard
      open
      onOpenChange={(open) => {
        if (!open) {
          preview.dismiss()
        }
      }}
      closeDelay={120}
    >
      {createPortal(
        <HoverCardTrigger asChild>
          <span aria-hidden className="pointer-events-none fixed" style={{ left, top, height }} />
        </HoverCardTrigger>,
        document.body
      )}
      <HoverCardContent
        side={top + height / 2 < window.innerHeight / 2 ? 'bottom' : 'top'}
        sideOffset={CARD_OFFSET}
        collisionPadding={WINDOW_MARGIN}
        onPointerEnter={preview.keepOpen}
        onPointerLeave={(event) => {
          if (event.currentTarget.querySelector(':focus-visible')) {
            event.preventDefault()
          }
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            preview.dismiss()
          }
        }}
        className="flex max-h-(--radix-hover-card-content-available-height) w-96 max-w-[calc(100vw-1rem)] flex-col"
      >
        <div
          ref={contentRef}
          role="region"
          aria-label={label}
          tabIndex={-1}
          className="scrollbar-sleek -m-4 min-h-0 overflow-y-auto rounded-md p-4 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none"
          onClickCapture={(event) => {
            // Retry disappears on success. Keep keyboard focus on the result.
            if (event.detail === 0) {
              event.currentTarget.focus({ preventScroll: true })
            }
          }}
        >
          {children}
        </div>
      </HoverCardContent>
    </HoverCard>
  )
}
