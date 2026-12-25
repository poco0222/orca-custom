import type { AgentMarkKind } from '@/components/agent/status/mark/agent-mark'
import { AgentMark } from '@/components/agent/status/mark/AgentMark'

/** One 12px status mark, or a grey ring while the state is not known. The row's label carries the
 *  state for assistive technology, so the mark itself is decorative. */
export function WorkerDockGlyph({ mark }: { mark: AgentMarkKind | null }) {
  return (
    <span
      aria-hidden="true"
      data-worker-dock-glyph={mark ?? 'unknown'}
      className="inline-flex size-3 shrink-0 items-center justify-center"
    >
      {mark ? (
        <AgentMark kind={mark} />
      ) : (
        <span className="block size-2 rounded-full border-[1.5px] border-muted-foreground" />
      )}
    </span>
  )
}
