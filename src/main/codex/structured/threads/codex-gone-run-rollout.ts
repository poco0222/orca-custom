import { lstat, readlink, realpath } from 'node:fs/promises'
import { join, parse, sep } from 'node:path'
import { errnoCodeOrUnknown } from '../../../../shared/errors/errno-code'

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const THREAD_ID = new RegExp(`^${UUID}$`, 'i')
const DATED_ROLLOUT = new RegExp(
  `(?:^|/)sessions/(\\d{4}/\\d{2}/\\d{2}/rollout-[^/:]+-(${UUID})(?:_${UUID})?\\.jsonl)$`,
  'i'
)

export function canonicalCodexGoneRunThreadId(value: unknown): string | undefined {
  return typeof value === 'string' && THREAD_ID.test(value) ? value.toLowerCase() : undefined
}

function stripExtendedDrivePath(path: string): string {
  return path.replace(/^[\\/]{2}\?[\\/](?=[a-z]:[\\/])/i, '')
}

export function extractCodexDatedPlainRolloutSuffix(
  rawPath: unknown,
  expectedThreadId: string
): string | undefined {
  if (typeof rawPath !== 'string' || rawPath.length > 4096) {
    return
  }
  const path = stripExtendedDrivePath(rawPath).replace(/\\/g, '/')
  const withoutDrive = path.replace(/^[a-z]:(?=\/)/i, '')
  if (
    path.startsWith('//') ||
    /[:\0]/.test(withoutDrive) ||
    withoutDrive.split('/').includes('..')
  ) {
    return
  }
  const match = DATED_ROLLOUT.exec(withoutDrive)
  return match?.[2].toLowerCase() === expectedThreadId.toLowerCase() &&
    Buffer.byteLength(match[1].slice(match[1].lastIndexOf('/') + 1)) <= 255
    ? match[1]
    : undefined
}

export function localCodexGoneRunPath(path: unknown): string | undefined {
  if (typeof path !== 'string') {
    return
  }
  const local = stripExtendedDrivePath(path)
  if (local.includes('\0') || /^[\\/]{2}/.test(local)) {
    return
  }
  if (process.platform === 'win32') {
    return /^[a-z]:[\\/][^:]*$/i.test(local) ? local : undefined
  }
  return local.startsWith('/') && !local.includes(':') ? local : undefined
}

class UnsupportedCodexGoneRunPath extends Error {}

export function isUnsupportedCodexGoneRunPath(error: unknown): boolean {
  return (
    error instanceof UnsupportedCodexGoneRunPath ||
    /^(ENAMETOOLONG|EINVAL)$/.test(errnoCodeOrUnknown(error))
  )
}

export function resolveLocalCodexGoneRunPath(base: string, path: string): string {
  const absolute = localCodexGoneRunPath(path)
  if (absolute) {
    return absolute
  }
  if (!path || /^[\\/]|[:\0]/.test(path) || (process.platform !== 'win32' && path.includes('\\'))) {
    throw new UnsupportedCodexGoneRunPath()
  }
  return `${base}${base.endsWith(sep) ? '' : sep}${path}`
}

/** Check each link before following it. A realpath alone can cross a UNC junction. */
export async function physicalLocalCodexGoneRunPath(path: string, depth = 0): Promise<string> {
  const local = localCodexGoneRunPath(path)
  if (!local || depth >= 40) {
    throw new UnsupportedCodexGoneRunPath()
  }
  const { root } = parse(local)
  let current = root
  for (const segment of local
    .slice(root.length)
    .split(process.platform === 'win32' ? /[\\/]+/ : /\/+/)
    .filter(Boolean)) {
    const next = join(current, segment)
    const entry = await lstat(next)
    if (entry.isSymbolicLink()) {
      const target = resolveLocalCodexGoneRunPath(current, await readlink(next))
      current = await physicalLocalCodexGoneRunPath(target, depth + 1)
    } else {
      current = next
    }
  }
  const physical = localCodexGoneRunPath(await realpath(current))
  if (!physical) {
    throw new UnsupportedCodexGoneRunPath()
  }
  return physical
}
