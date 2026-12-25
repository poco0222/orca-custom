/** Unread, apart from the state its logo wears. Over the close button's place, it steps aside for the button. */
export function TabUnreadDot({ closable }: { closable: boolean }): React.JSX.Element {
  return (
    <span
      aria-hidden
      data-tab-unread-dot=""
      className={
        closable
          ? 'pointer-events-none absolute top-[calc(50%-2.5px)] right-[13px] size-[5px] rounded-full bg-foreground group-hover:opacity-0 group-has-[[data-tab-close-button]:focus-visible]:opacity-0'
          : 'mr-1 size-[5px] shrink-0 rounded-full bg-foreground'
      }
    />
  )
}
