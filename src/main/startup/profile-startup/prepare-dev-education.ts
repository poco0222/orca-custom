import type { Store } from '../../persistence/loading-store/store'

export async function prepareFirstRunEducationState(store: Store, isDev: boolean): Promise<void> {
  if (isDev) {
    const { shouldSuppressDevEducation, suppressDevEducationForStore } =
      await import('./dev-education-suppression')
    if (shouldSuppressDevEducation({ isDev })) {
      suppressDevEducationForStore(store)
    }
  }
}
