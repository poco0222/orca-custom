import { createContext, useState } from 'react'
import {
  ChevronDown,
  Folder,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  Server
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { WorktreeGitIdentityDisplay } from '../../../../../../shared/worktree/row-display/git-identity-display'
import { NativeChatComposerBranchPicker } from './NativeChatComposerBranchPicker'
import { NativeChatSlackMirrorItem } from '../../slack-mirror/NativeChatSlackMirrorItem'
import { NativeChatAntigravityAuthChip } from '../../antigravity-auth/NativeChatAntigravityAuthChip'

export const NativeChatComposerMergedFooterContext = createContext(false)

type Props = {
  hostId?: ExecutionHostId
  displayedMachine?: string
  renderMachineName: (className: string) => React.ReactNode
  checkout?: string
  kindLabel: string | null
  path?: string
  identity: WorktreeGitIdentityDisplay | null
  label?: string
  identityCopyValue?: string
  switchableBranch: string | null
  rowWorktreeId?: string
  repoId?: string
  isWorking: boolean
  footerTextClassName: string
  copyIdentityButton: React.ReactNode
  onCopy: (value: string | undefined) => Promise<void>
}

export function NativeChatComposerMergedWorkspace({
  hostId,
  displayedMachine,
  renderMachineName,
  checkout,
  kindLabel,
  path,
  identity,
  label,
  identityCopyValue,
  switchableBranch,
  rowWorktreeId,
  repoId,
  isWorking,
  footerTextClassName,
  copyIdentityButton,
  onCopy
}: Props): React.JSX.Element {
  const t = useTranslate()
  const [popoverOpen, setPopoverOpen] = useState(false)
  const compactLabel = [checkout, label].filter(Boolean).join(' · ') || displayedMachine || ''

  const popoverCopyIdentityButton =
    identity && label ? (
      <Button
        type="button"
        variant="ghost"
        size="xs-compact"
        className="h-auto min-h-6 min-w-0 max-w-full shrink items-start justify-start text-left whitespace-normal"
        aria-label={t('components.native-chat.composerWorkspace.copyIdentity', 'Copy {{value0}}', {
          value0: label
        })}
        onClick={() => void onCopy(identityCopyValue)}
      >
        {identity.kind === 'branch' ? (
          <GitBranch className="mt-0.5 size-3 shrink-0" aria-hidden />
        ) : (
          <GitCommitHorizontal className="mt-0.5 size-3 shrink-0" aria-hidden />
        )}
        <span className="min-w-0 break-all font-mono text-xs">{label}</span>
      </Button>
    ) : null

  return (
    <div
      data-custom-composer-workspace=""
      className="@container relative flex h-6 w-full min-w-0 items-center gap-1 overflow-x-clip text-2xs text-chat-foreground-faint"
    >
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        <div
          data-composer-workspace-min=""
          className={
            popoverOpen
              ? 'inline-flex shrink-0 items-center'
              : 'pointer-events-none invisible absolute inline-flex shrink-0 items-center @max-[290px]:pointer-events-auto @max-[290px]:visible @max-[290px]:static'
          }
        >
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="xs-tight"
              data-custom-composer-workspace-trigger=""
              aria-label={
                compactLabel || t('components.native-chat.composerWorkspace.worktree', 'Worktree')
              }
              title={compactLabel || undefined}
            >
              {identity ? (
                <FolderGit2 className="size-3 shrink-0" aria-hidden />
              ) : (
                <Folder className="size-3 shrink-0" aria-hidden />
              )}
              <ChevronDown className="size-2.5 shrink-0 opacity-60" aria-hidden />
            </Button>
          </PopoverTrigger>
        </div>
        <PopoverContent
          data-custom-composer-workspace-popover=""
          side="top"
          align="start"
          collisionPadding={8}
          className="w-[min(19rem,calc(100vw-24px))] max-w-(--radix-popover-content-available-width)"
          onInteractOutside={(event) => {
            const target = event.target
            if (
              target instanceof Element &&
              target.closest('[data-slot="popover-content"], [data-slot="dropdown-menu-content"]')
            ) {
              event.preventDefault()
            }
          }}
        >
          <div className="flex flex-col gap-1.5 p-2.5 text-xs text-popover-foreground">
            {hostId ? (
              <div className="flex items-start gap-1.5 px-1.5 py-0.5">
                <Server className="mt-0.5 size-3 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0 flex-1 select-text break-all">
                  {renderMachineName('min-w-0 break-all')}
                </span>
              </div>
            ) : null}
            {checkout ? (
              <div className="flex flex-col gap-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="xs-compact"
                  className="h-auto min-h-6 min-w-0 max-w-full justify-start text-left whitespace-normal"
                  aria-label={t(
                    'components.native-chat.composerWorkspace.copyIdentity',
                    'Copy {{value0}}',
                    { value0: checkout }
                  )}
                  onClick={() => void onCopy(checkout)}
                >
                  <Folder className="mt-0.5 size-3 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 break-all">
                    {checkout}
                    {kindLabel ? (
                      <span className="font-normal text-muted-foreground"> · {kindLabel}</span>
                    ) : null}
                  </span>
                </Button>
                {path ? (
                  <button
                    type="button"
                    onClick={() => void onCopy(path)}
                    className="pl-6 text-left font-mono text-2xs break-all text-muted-foreground hover:text-foreground"
                    aria-label={t(
                      'components.native-chat.composerWorkspace.copyIdentity',
                      'Copy {{value0}}',
                      { value0: path }
                    )}
                  >
                    {path}
                  </button>
                ) : null}
              </div>
            ) : null}
            {identity ? (
              <div className="flex min-w-0 items-start">
                {switchableBranch && rowWorktreeId && repoId && hostId && path ? (
                  <NativeChatComposerBranchPicker
                    worktreeId={rowWorktreeId}
                    worktreePath={path}
                    hostId={hostId}
                    repoId={repoId}
                    branch={switchableBranch}
                    turnActive={isWorking}
                    textClassName="min-w-0 break-all text-xs"
                    wrap
                    onCopyBranch={() => void onCopy(switchableBranch)}
                    fallback={popoverCopyIdentityButton}
                  />
                ) : (
                  popoverCopyIdentityButton
                )}
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2 empty:hidden">
              <NativeChatSlackMirrorItem />
              <NativeChatAntigravityAuthChip textClassName={footerTextClassName} />
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {hostId ? (
        <span
          data-custom-composer-ws-host=""
          className="hidden min-w-0 max-w-32 shrink items-center gap-1 @min-[290px]:flex"
        >
          <Server className="size-3 shrink-0" aria-hidden />
          {renderMachineName(footerTextClassName)}
        </span>
      ) : null}
      {checkout ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-custom-composer-ws-repo=""
              className={
                identity
                  ? 'hidden h-6 min-w-0 max-w-28 shrink justify-start @min-[220px]:inline-flex @min-[360px]:max-w-44'
                  : 'hidden h-6 min-w-0 max-w-44 shrink justify-start @min-[140px]:inline-flex'
              }
              aria-label={t(
                'components.native-chat.composerWorkspace.copyIdentity',
                'Copy {{value0}}',
                { value0: checkout }
              )}
              onClick={() => void onCopy(checkout)}
            >
              <Folder className="size-3" aria-hidden />
              <span className={footerTextClassName}>{checkout}</span>
              {kindLabel ? (
                <span
                  className={`${footerTextClassName} hidden max-w-[max(0px,calc(100%_-_var(--spacing)*5))] shrink-0 font-normal text-chat-foreground-faint @min-[360px]:inline`}
                >
                  · {kindLabel}
                </span>
              ) : null}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {path}
          </TooltipContent>
        </Tooltip>
      ) : null}
      <span
        data-custom-composer-ws-slack=""
        className="inline-flex min-w-0 shrink items-center empty:hidden @max-[220px]:pointer-events-none @max-[220px]:invisible @max-[220px]:absolute @max-[220px]:max-w-0 @max-[220px]:overflow-hidden has-[[aria-expanded=true]]:pointer-events-auto has-[[aria-expanded=true]]:visible has-[[aria-expanded=true]]:static has-[[aria-expanded=true]]:max-w-none"
      >
        <NativeChatSlackMirrorItem />
      </span>
      {identity ? (
        <div
          data-custom-composer-ws-branch=""
          className="flex min-w-0 flex-1 items-center @max-[140px]:pointer-events-none @max-[140px]:invisible @max-[140px]:absolute @max-[140px]:max-w-0 @max-[140px]:overflow-hidden has-[[aria-expanded=true]]:pointer-events-auto has-[[aria-expanded=true]]:visible has-[[aria-expanded=true]]:static has-[[aria-expanded=true]]:max-w-none"
        >
          {switchableBranch && rowWorktreeId && repoId && hostId && path ? (
            <NativeChatComposerBranchPicker
              worktreeId={rowWorktreeId}
              worktreePath={path}
              hostId={hostId}
              repoId={repoId}
              branch={switchableBranch}
              turnActive={isWorking}
              textClassName={footerTextClassName}
              onCopyBranch={() => void onCopy(switchableBranch)}
              fallback={copyIdentityButton}
            />
          ) : (
            copyIdentityButton
          )}
        </div>
      ) : null}
      <span
        data-custom-composer-ws-auth=""
        className="ml-auto flex min-w-0 shrink items-center empty:hidden @max-[220px]:pointer-events-none @max-[220px]:invisible @max-[220px]:absolute @max-[220px]:max-w-0 @max-[220px]:overflow-hidden has-[[aria-expanded=true]]:pointer-events-auto has-[[aria-expanded=true]]:visible has-[[aria-expanded=true]]:static has-[[aria-expanded=true]]:max-w-none"
      >
        <NativeChatAntigravityAuthChip textClassName={footerTextClassName} />
      </span>
    </div>
  )
}
