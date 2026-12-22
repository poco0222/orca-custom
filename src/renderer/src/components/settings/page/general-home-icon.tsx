import type React from 'react'
import { House, type LucideProps } from 'lucide-react'

export function GeneralHomeIcon(props: LucideProps): React.JSX.Element {
  return <House aria-hidden="true" {...props} />
}
