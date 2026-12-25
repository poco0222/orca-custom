// Keep mounted for fading; hidden state is inert and excluded from assistive technology.
// A glass pill, a circle until the turn below has something to say: a translucent blurred panel fill and the composer's hairline keep it light over busy text.
// Over a worker pill or its open card it rides 8px above them (--native-chat-worker-jump-lift);
// in a pane too short for both it steps aside while the card is open.

import { ArrowDown } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import type { NativeChatJumpStatus } from './use-native-chat-jump-button'

/** Keeps focus where the reader was typing: a pointer press never moves it here. */
function keepFocus(event: React.MouseEvent): void {
  event.preventDefault()
}

function statusWords(status: NativeChatJumpStatus, t: Translate): string {
  switch (status) {
    case 'writing':
      return t('components.native-chat.jumpStatus.writing', 'Still writing')
    case 'done':
      return t('components.native-chat.jumpStatus.done', 'Finished')
    case 'stopped':
      return t('components.native-chat.jumpStatus.stopped', 'Stopped')
  }
}

export function NativeChatJumpToLatest({
  visible,
  onJump,
  label,
  status
}: {
  visible: boolean
  onJump: () => void
  /** Jump to latest by default; names the button and its tooltip. */
  label?: string
  /** What the reader scrolled away from is doing; the arrow alone without it. */
  status?: NativeChatJumpStatus
}): React.JSX.Element {
  const t = useTranslate()
  const name = label ?? t('components.native-chat.jumpToLatest', 'Jump to latest')
  const words = status && statusWords(status, t)
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={words ? `${words}, ${name}` : name}
          data-shown={visible}
          data-native-chat-jump-latest=""
          inert={!visible}
          aria-hidden={!visible || undefined}
          onMouseDown={keepFocus}
          onClick={onJump}
          className="absolute bottom-[max(calc(var(--spacing)*3),var(--native-chat-worker-jump-lift,0px))] left-1/2 flex h-8 min-w-8 -translate-x-1/2 items-center justify-center rounded-full border px-[7px] border-chat-composer-border bg-popover/80 text-popover-foreground shadow-sm data-[shown=true]:backdrop-blur-md motion-safe:[transition:opacity_150ms_ease-out,translate_150ms_ease-out,background-color_150ms_ease-out,backdrop-filter_150ms_step-end] motion-safe:data-[shown=true]:[transition:opacity_150ms_ease-out,translate_150ms_ease-out,background-color_150ms_ease-out,backdrop-filter_0ms] hover:bg-popover/95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:border-white/18 dark:bg-secondary/95 dark:hover:bg-accent [[data-worker-dock-cramped]_&]:invisible data-[shown=false]:pointer-events-none data-[shown=false]:translate-y-1 data-[shown=false]:opacity-0"
        >
          {words ? <span className="mx-1 whitespace-nowrap text-xs">{words}</span> : null}
          <ArrowDown className="size-4 shrink-0" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {name}
      </TooltipContent>
    </Tooltip>
  )
}
