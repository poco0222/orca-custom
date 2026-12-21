export type FaceKind = 'project' | 'workspace' | 'bot'
export type FaceEntry = { id: string; time?: number | null }

/** Faces per pack: Blocks for projects, Doodles for workspaces, Stamps for bots (@winkfold/avatars 2.4.0). */
export const FACE_POOL_SIZE: Record<FaceKind, number> = { project: 26, workspace: 20, bot: 16 }

// FNV-1a, the same hash as Winkfold's hashSeed, without loading every pack's art.
function fnv1a(input: string): number {
  let hash = 2166136261
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

/** One id's own face, used when it has no creation time or is not in the catalog yet. */
export function faceIndex(kind: FaceKind, id: string): number {
  return fnv1a(`${kind}:${id}`) % FACE_POOL_SIZE[kind]
}

const timeOf = (entry: FaceEntry): number | null =>
  typeof entry.time === 'number' && Number.isFinite(entry.time) ? entry.time : null

function assign(kind: FaceKind, entries: readonly FaceEntry[]): Map<string, number> {
  const size = FACE_POOL_SIZE[kind]
  const out = new Map<string, number>()
  const timed = new Map<string, number>()
  for (const entry of entries) {
    const time = timeOf(entry)
    if (time === null) {
      continue
    }
    const known = timed.get(entry.id)
    // The same id listed twice (e.g. one repo on several hosts) keeps its earliest time.
    if (known === undefined || time < known) {
      timed.set(entry.id, time)
    }
  }
  // Oldest first, so a newcomer never moves the faces already shown; the id breaks ties.
  const order = [...timed].sort(([a, ta], [b, tb]) => ta - tb || (a < b ? -1 : a > b ? 1 : 0))
  let used = new Set<number>()
  for (const [id] of order) {
    if (used.size >= size) {
      used = new Set()
    }
    let index = faceIndex(kind, id)
    while (used.has(index)) {
      index = (index + 1) % size
    }
    used.add(index)
    out.set(id, index)
  }
  for (const entry of entries) {
    if (!out.has(entry.id)) {
      out.set(entry.id, faceIndex(kind, entry.id))
    }
  }
  return out
}

const byArray: Record<FaceKind, WeakMap<readonly FaceEntry[], Map<string, number>>> = {
  project: new WeakMap(),
  workspace: new WeakMap(),
  bot: new WeakMap()
}
const lastByKind: Partial<Record<FaceKind, { key: string; map: Map<string, number> }>> = {}

/**
 * Distinct, stable faces for a whole catalog (pass every entry, not just the visible rows): probed in creation
 * order so an id keeps its face as others are added. Cached per array, and by content across equal arrays.
 */
export function faceIndexes(kind: FaceKind, entries: readonly FaceEntry[]): Map<string, number> {
  const cached = byArray[kind].get(entries)
  if (cached) {
    return cached
  }
  const key = entries.map((entry) => `${entry.id}\u0001${timeOf(entry) ?? ''}`).join('\u0002')
  const last = lastByKind[kind]
  const map = last && last.key === key ? last.map : assign(kind, entries)
  lastByKind[kind] = { key, map }
  byArray[kind].set(entries, map)
  return map
}
