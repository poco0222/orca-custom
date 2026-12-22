import { normalizeForgeWebHost } from '../../../../shared/git/remotes/git-remote-host-alias'
import { getPublicForgeProviderForHost } from '../../../../shared/git/remotes/public-forge-host'
import { getGiteaAuthConfig } from '../../../gitea/auth-config'
import { parseGiteaRepoRef } from '../../../gitea/repository-ref'

function normalizeRepoPath(rawPath: string): string {
  return rawPath.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '')
}

export function buildComparePrUrl(remoteUrl: string, branch: string): string | null {
  const trimmed = remoteUrl.trim().replace(/^git\+/i, '')
  let protocol: 'http:' | 'https:' = 'https:'
  let host: string | undefined
  let repoPath: string | undefined

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        protocol = parsed.protocol
        // Use parsed.host (never userinfo) so embedded HTTPS credentials never leak into browser URLs.
        host = parsed.host.toLowerCase()
      } else if (parsed.protocol === 'ssh:' || parsed.protocol === 'git:') {
        host = normalizeForgeWebHost(parsed.hostname)
      } else {
        return null
      }
      repoPath = normalizeRepoPath(parsed.pathname)
    } catch {
      return null
    }
  } else {
    // Reject `@`, `?`, `#`, `\` inside host/path so malformed SCP remotes cannot inject userinfo or queries.
    const sshMatch = /^[^@/\s]+@(\[[^\]]+\]|[^:@/?#\\\s]+):([^?#\\\s]+)$/.exec(trimmed)
    host = sshMatch?.[1] ? normalizeForgeWebHost(sshMatch[1]) : undefined
    repoPath = sshMatch?.[2] ? normalizeRepoPath(sshMatch[2]) : undefined
  }
  if (!host || !repoPath) {
    return null
  }
  const encodedBranch = encodeURIComponent(branch)
  const provider = getPublicForgeProviderForHost(host)
  if (provider && provider !== 'github' && provider !== 'gitea') {
    return null
  }
  const configured = getGiteaAuthConfig().apiBaseUrl
  const gitea = configured && !provider ? parseGiteaRepoRef(trimmed) : null
  let candidate = `${protocol}//${host}/${repoPath}/compare/${encodedBranch}?expand=1`
  if (configured && gitea && new URL(configured).hostname === gitea.host) {
    const server = new URL(configured)
    if (gitea.explicitHttpRemote && server.href !== new URL(gitea.apiBaseUrl).href) {
      return null
    }
    const base = server.origin + server.pathname.replace(/\/api\/v1$/i, '')
    candidate = `${base}/${encodeURIComponent(gitea.owner)}/${encodeURIComponent(gitea.repo)}/compare/${encodedBranch}?expand=1`
  } else if (!provider) {
    // Preserve generic two-part GitHub Enterprise links without proposing a review on other forges.
    if (/gitlab|bitbucket/i.test(host) || repoPath.split('/').length !== 2) {
      return null
    }
  }
  try {
    const validated = new URL(candidate)
    if (
      (validated.protocol !== 'https:' && validated.protocol !== 'http:') ||
      validated.username ||
      validated.password
    ) {
      return null
    }
    return validated.toString()
  } catch {
    return null
  }
}
