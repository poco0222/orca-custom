import type { HostedReviewProvider } from '../../../../../../shared/source-control/hosted-review/hosted-review-contracts'
import { supportsHostedReviewCreation } from '../../../../../../shared/source-control/hosted-review/hosted-review-creation-providers'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type {
  LocalizedHostedReviewCopy,
  SupportedHostedReviewCopyProvider
} from '@/i18n/hosted-review-localized-copy'

// Commands stay untranslated.
const GITHUB_SIGN_IN_COMMAND = 'gh auth login'

export function authRequiredDetail(
  provider: SupportedHostedReviewCopyProvider,
  copy: LocalizedHostedReviewCopy,
  t: Translate = translate
): string {
  if (provider === 'gitea') {
    // Token alone no longer authenticates: the token is only sent to the configured server origin.
    return t(
      'sourceControl.createReviewFailure.authRequiredGitea',
      'Gitea is not authenticated. Next step: set ORCA_GITEA_TOKEN and your Gitea server URL in Settings > Integrations (or ORCA_GITEA_API_BASE_URL) in this environment.'
    )
  }
  return t(
    'sourceControl.createReviewFailure.authRequiredCommand',
    '{{providerName}} is not authenticated. Next step: run {{command}} in this environment.',
    { providerName: copy.providerName, command: GITHUB_SIGN_IN_COMMAND }
  )
}

/** Short sign-in step for space-constrained surfaces like the Create PR dropdown hint. */
export function hostedReviewSignInHint(
  provider: HostedReviewProvider | undefined,
  t: Translate = translate
): string {
  // An older host may still report a service this build can't sign in to.
  if (provider && !supportsHostedReviewCreation(provider)) {
    return t(
      'auto.components.right.sidebar.source.control.dropdown.items.blockedUnsupportedProvider',
      'Unsupported provider'
    )
  }
  if (provider === 'gitea') {
    return t(
      'sourceControl.createReviewFailure.signInHintGitea',
      'Set ORCA_GITEA_TOKEN and your Gitea server URL in Settings > Integrations'
    )
  }
  return t(
    'sourceControl.createReviewFailure.signInHintCommand',
    'Run {{command}} in this environment',
    { command: GITHUB_SIGN_IN_COMMAND }
  )
}
