import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'

/** Mount children only while open or closing; keep open-only work inside a child component. */
export function NativeChatExpandable({
  open,
  flow = false,
  children
}: {
  open: boolean
  /** A step's detail opens on the steps' own beat (native-chat-tool-flow.css). */
  flow?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <Collapsible open={open}>
      <CollapsibleContent animation="height" data-flow-fold={flow ? '' : undefined}>
        {children}
      </CollapsibleContent>
    </Collapsible>
  )
}
