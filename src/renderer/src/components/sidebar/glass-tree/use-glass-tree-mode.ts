import { useGlassTheme } from '@/lib/glass-theme'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { selectDrawsWorktreeCardV2 } from '@/store/appearance/worktree-card-style'

/**
 * The glass tree's one target: a glass theme with v2 cards and compact session rows. Full session rows, other card
 * styles and non-glass themes keep the app's own cards, backplates and feedback untouched.
 */
export function useGlassTreeMode(): boolean {
  const glass = useGlassTheme()
  const v2 = useAppStoreFields(['settings', 'worktreeCardsIntroChoice'], selectDrawsWorktreeCardV2)
  const compact = useAppStoreKey('agentActivityDisplayMode', (mode) => mode === 'compact')
  return glass && v2 && compact
}
