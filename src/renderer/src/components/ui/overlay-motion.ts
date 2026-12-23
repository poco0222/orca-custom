export const OVERLAY_EASE_CLASS = 'ease-[cubic-bezier(0.165,0.84,0.44,1)]'

/** Reduced motion drops the travel; some surfaces also open at once. */
export const POPPER_SLIDE_CLASS =
  'motion-safe:data-[side=bottom]:slide-in-from-top-1 motion-safe:data-[side=left]:slide-in-from-right-1 motion-safe:data-[side=right]:slide-in-from-left-1 motion-safe:data-[side=top]:slide-in-from-bottom-1'

/** Entry only: menus and popovers unmount as they close, so focus and typing move on at once. */
export const POPPER_ENTRY_CLASS = `${OVERLAY_EASE_CLASS} ${POPPER_SLIDE_CLASS} data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-safe:data-[state=open]:zoom-in-[0.98]`

export const INSTANT_REDUCED_POPPER_ENTRY_CLASS = `${POPPER_ENTRY_CLASS} motion-reduce:data-[state=open]:animate-none`
