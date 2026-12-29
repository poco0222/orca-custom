import { useRef } from 'react'

/** Leaving a field commits its draft, except by a key that already saved or dropped it: that blur
 *  fires before React shows the new draft, so it would commit the old one. */
export function useCommitOnBlur(commit: () => void): {
  onBlur: () => void
  blurAfterKey: (field: HTMLElement) => void
} {
  const settledByKey = useRef(false)
  return {
    onBlur: () => {
      if (!settledByKey.current) {
        commit()
      }
    },
    blurAfterKey: (field) => {
      settledByKey.current = true
      field.blur()
      settledByKey.current = false
    }
  }
}
