import { AlertCircle, Minimize2 } from 'lucide-react'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import { cn } from '@/lib/class-names'
import { useWindowStreamVisible } from '@/lib/window-activity/use-window-stream-visibility'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { useNativeChatPaneVisible } from '../../pane/ownership/native-chat-pane-lifetime'
import { NativeChatActivityOrb } from '../reasoning/companion/orb/NativeChatActivityOrb'

export type NativeChatCompactionRowState = 'running' | 'compacted' | 'failed'

/** A compaction marks where the agent's history was summarized: a centered label between two
 *  short fading rules, so it reads as a quiet break without a line across the transcript. Each
 *  rule fades in toward the label, from whichever side the reading direction puts it on. */
export function NativeChatCompactionRow({
  label,
  sizes,
  detail,
  state = 'compacted'
}: {
  label: string
  /** The context sizes the provider reported, such as "152k → 9.8k tokens". */
  sizes?: string
  /** A failure's whole provider detail, which the sentence may cut. */
  detail?: string
  state?: NativeChatCompactionRowState
}): React.JSX.Element {
  const failed = state === 'failed'
  const rule = failed ? 'to-destructive/40' : 'to-foreground/25 dark:to-foreground/15'
  const Icon = failed ? AlertCircle : Minimize2
  return (
    <div
      role="separator"
      aria-label={sizes ? `${label} · ${sizes}` : label}
      title={detail}
      className={cn(
        'flex items-center justify-center gap-2.5 py-1 text-xs',
        failed ? 'text-destructive' : 'text-chat-foreground-faint'
      )}
    >
      <span
        aria-hidden
        className={cn('h-px w-7 shrink-0 bg-linear-to-r from-transparent rtl:bg-linear-to-l', rule)}
      />
      <span className="inline-flex min-w-0 items-center gap-1.5">
        {state === 'running' ? <CompactingOrb /> : <Icon aria-hidden className="size-3 shrink-0" />}
        <span
          className={cn(
            failed ? 'text-pretty break-words' : 'truncate',
            state === 'running' && 'shimmer motion-reduce:animate-none'
          )}
        >
          {label}
          {sizes ? <span className="tabular-nums"> · {sizes}</span> : null}
        </span>
      </span>
      <span
        aria-hidden
        className={cn('h-px w-7 shrink-0 bg-linear-to-l from-transparent rtl:bg-linear-to-r', rule)}
      />
    </div>
  )
}

/** The chat's orb while it compacts: the one at the transcript's end steps aside for this row. */
function CompactingOrb(): React.JSX.Element {
  const reducesEffects = useAppStoreKey(
    'settings',
    (settings) => settings?.reduceVisualEffects === true
  )
  const still = usePrefersReducedMotion() || reducesEffects
  const visible = useWindowStreamVisible(0)
  const paneVisible = useNativeChatPaneVisible()
  return (
    <span data-native-chat-compaction-orb="" className="-my-0.5 shrink-0">
      <NativeChatActivityOrb look="weaving" still={still} held={!visible || !paneVisible} />
    </span>
  )
}
