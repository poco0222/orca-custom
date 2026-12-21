import { previewableWebUrl } from '@/components/native-chat/links/previews/native-chat-web-link-preview'
import {
  parseGitHubIssueOrPRLink,
  type GitHubIssueOrPRLink
} from '../../../../../../shared/github/repositories/links'
import { githubRepoIdentityKey } from '../../../../../../shared/github/repositories/repository-identity-key'

export type TerminalUrlLocalReason = 'private' | 'sensitive' | 'unknownOwner'

/** What a terminal URL hover may do. Only `preview` and a clicked `manual` ever leave the machine. */
export type TerminalUrlPreviewPolicy =
  | { kind: 'none' }
  | { kind: 'local'; reason: TerminalUrlLocalReason; display: string }
  | { kind: 'manual'; display: string; github: GitHubIssueOrPRLink | null }
  | { kind: 'preview'; github: GitHubIssueOrPRLink | null }

// Whole-segment matches: sign-in flows and one-time actions a fetch could consume or reveal.
const ACTION_SEGMENTS = new Set([
  'accept',
  'activate',
  'activation',
  'approve',
  'auth',
  'authenticate',
  'authorize',
  'callback',
  'cancel',
  'confirm',
  'confirmation',
  'consent',
  'delete',
  'hooks',
  'invitation',
  'invitations',
  'invite',
  'login',
  'logout',
  'magic',
  'magic-link',
  'mfa',
  '2fa',
  'remove',
  'reset',
  'reset-password',
  'revoke',
  'session',
  'sessions',
  'sign-in',
  'sign-out',
  'sign_in',
  'signin',
  'signout',
  'unsubscribe',
  'verification',
  'verify'
])
// Any word of a segment: names that only appear around secrets.
const SECRET_WORDS = new Set([
  'apikey',
  'credential',
  'credentials',
  'jwt',
  'oauth',
  'oauth2',
  'otp',
  'passwd',
  'password',
  'saml',
  'secret',
  'secrets',
  'sso',
  'token',
  'tokens',
  'webhook',
  'webhooks'
])
const SECRET_HOST_LABELS = new Set([
  'account',
  'accounts',
  'auth',
  'hooks',
  'idp',
  'login',
  'oauth',
  'signin',
  'sso',
  'webhook',
  'webhooks'
])
const TOKEN_PREFIX =
  /^(gh[pousr]_|github_pat_|glpat-|xox[abprs]-|sk-|sk_live_|pk_live_|rk_live_|akia|asia|aiza|ya29\.|eyj)/i
const HASH_PARENTS = new Set(['blame', 'blob', 'commit', 'commits', 'compare', 'raw', 'tree'])
const PRIVATE_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home.arpa', '.corp']

function looksLikeToken(segment: string, parent: string | undefined): boolean {
  if (TOKEN_PREFIX.test(segment)) {
    return true
  }
  if (/^[0-9a-f]{32,}$/i.test(segment)) {
    // Long commit ids are public; other long hex runs are usually keys.
    return !(parent && HASH_PARENTS.has(parent))
  }
  return segment
    .split(/[-_.~]/)
    .some(
      (part) =>
        part.length >= 16 && /\d/.test(part) && /[a-z]/i.test(part) && !/^[0-9a-f]+$/i.test(part)
    )
}

function isPrivateHost(host: string): boolean {
  return (
    !host.includes('.') ||
    host === 'localhost' ||
    /^[\d.]+$/.test(host) ||
    host.startsWith('[') ||
    host.includes(':') ||
    PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix))
  )
}

function hasSensitivePath(url: URL): boolean {
  const host = url.hostname.toLowerCase()
  if (host.split('.').some((label) => SECRET_HOST_LABELS.has(label))) {
    return true
  }
  let parent: string | undefined
  for (const raw of url.pathname.split('/')) {
    if (!raw) {
      continue
    }
    let segment: string
    try {
      segment = decodeURIComponent(raw)
    } catch {
      return true
    }
    const lower = segment.toLowerCase()
    const stem = lower.replace(/\.[a-z0-9]{1,5}$/, '')
    if (
      ACTION_SEGMENTS.has(stem) ||
      stem.split(/[-_.]/).some((word) => SECRET_WORDS.has(word)) ||
      /[^@\s/]+@[^@\s/]+\.[a-z]{2,}/i.test(segment) ||
      looksLikeToken(segment, parent)
    ) {
      return true
    }
    parent = lower
  }
  return false
}

function ownerKey(identityKey: string): string {
  return identityKey.slice(0, identityKey.lastIndexOf('/'))
}

/** The owner part of a repo identity key, for `isKnownOwner`. */
export function githubOwnerKeyFromIdentityKey(identityKey: string): string {
  return ownerKey(identityKey)
}

/** Classifies a hovered terminal URL before any lookup. Nothing here touches the network. */
export function terminalUrlPreviewPolicy(
  href: string,
  {
    sourceKind,
    isKnownOwner
  }: {
    sourceKind: 'local' | 'runtime' | 'ssh'
    isKnownOwner: (ownerKey: string) => boolean
  }
): TerminalUrlPreviewPolicy {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return { kind: 'none' }
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { kind: 'none' }
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  // Never echo credentials, query values or the path of a refused URL back into the card.
  const origin = `${url.protocol}//${host}${url.port ? `:${url.port}` : ''}`
  const redacted =
    url.pathname.length > 1 || url.search || href.includes('#') ? `${origin}/…` : origin
  if (isPrivateHost(host)) {
    return { kind: 'local', reason: 'private', display: redacted }
  }
  if (
    url.username ||
    url.password ||
    url.search ||
    href.includes('?') ||
    href.includes('#') ||
    hasSensitivePath(url) ||
    !previewableWebUrl(href)
  ) {
    return { kind: 'local', reason: 'sensitive', display: redacted }
  }
  const display = `${host}${url.pathname === '/' ? '' : url.pathname}`
  const github = parseGitHubIssueOrPRLink(href)
  if (github && !isKnownOwner(ownerKey(githubRepoIdentityKey(github.slug)))) {
    return { kind: 'local', reason: 'unknownOwner', display }
  }
  // A direct SSH terminal's page fetch would run from this Mac; wait for the user to ask.
  return sourceKind === 'ssh' ? { kind: 'manual', display, github } : { kind: 'preview', github }
}
