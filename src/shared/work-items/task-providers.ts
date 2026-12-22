/** Every provider older profiles, workspaces and clients may still name. */
export type TaskProvider = 'github' | 'gitlab' | 'linear' | 'jira'

const KNOWN_TASK_PROVIDERS = new Set<unknown>([
  'github',
  'gitlab',
  'linear',
  'jira'
] satisfies TaskProvider[])

/** Providers this build can browse; the others are read-only history. */
export const TASK_PROVIDERS: readonly TaskProvider[] = ['github']

export function isTaskProvider(value: unknown): value is TaskProvider {
  return KNOWN_TASK_PROVIDERS.has(value)
}

export function normalizeTaskProviderSettings(value: {
  visibleTaskProviders: unknown
  defaultTaskSource: unknown
}): { visibleTaskProviders: TaskProvider[]; defaultTaskSource: TaskProvider } {
  const visibleTaskProviders = normalizeVisibleTaskProviders(value.visibleTaskProviders)
  const defaultTaskSource =
    visibleTaskProviders.find((provider) => provider === value.defaultTaskSource) ??
    visibleTaskProviders[0] ??
    'github'
  return { visibleTaskProviders, defaultTaskSource }
}

export function normalizeVisibleTaskProviders(value: unknown): TaskProvider[] {
  const visible = Array.isArray(value)
    ? TASK_PROVIDERS.filter((provider) => value.includes(provider))
    : []
  // Keep a selectable source for profiles that only listed removed providers.
  return visible.length > 0 ? visible : [...TASK_PROVIDERS]
}

export type TaskProviderAvailability = {
  gitlabInstalled: boolean
  linearConnected: boolean
}

export function filterAvailableTaskProviders(
  visibleProviders: readonly TaskProvider[],
  availability: TaskProviderAvailability
): TaskProvider[] {
  const available = visibleProviders.filter(
    (provider) =>
      (provider !== 'gitlab' || availability.gitlabInstalled) &&
      (provider !== 'linear' || availability.linearConnected)
  )
  return available.length > 0 ? available : ['github']
}

export function resolveVisibleTaskProvider(
  preferred: TaskProvider | null | undefined,
  visibleProviders: readonly TaskProvider[]
): TaskProvider {
  if (preferred && visibleProviders.includes(preferred)) {
    return preferred
  }
  return visibleProviders[0] ?? 'github'
}
