import { createContext, useContext, useMemo, useRef, useState, type RefObject } from 'react'

type RuntimeServersPageState = {
  installOpen: boolean
  setInstallOpen: (open: boolean) => void
  addButtonRef: RefObject<HTMLButtonElement | null>
}

const RuntimeServersPageContext = createContext<RuntimeServersPageState | null>(null)

/** Shares the install dialog's state with the Add server menu in the list header. */
export function RuntimeServersPageProvider({
  children
}: {
  children: React.ReactNode
}): React.JSX.Element {
  const [installOpen, setInstallOpen] = useState(false)
  const addButtonRef = useRef<HTMLButtonElement>(null)
  const value = useMemo(() => ({ installOpen, setInstallOpen, addButtonRef }), [installOpen])
  return (
    <RuntimeServersPageContext.Provider value={value}>
      {children}
    </RuntimeServersPageContext.Provider>
  )
}

export function useRuntimeServersPage(): RuntimeServersPageState {
  const value = useContext(RuntimeServersPageContext)
  if (!value) {
    throw new Error('useRuntimeServersPage must be used inside RuntimeServersPageProvider')
  }
  return value
}
