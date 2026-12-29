import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type {
  ProjectConfig,
  ProjectSecretConnectorsConfig
} from '../../../../../../shared/project/project-config-types'
import type { ProjectSecretBindingSummary } from '../../../../../../shared/project/secrets/project-secret-types'
import type { Translate } from '@/i18n/use-translate'
import {
  listProjectSecretBindings,
  setProjectSecretBinding,
  syncProjectConfigToRemoteHost
} from '@/lib/project-secrets/project-secret-host-client'
import type { SecretBindingSaveInput } from './ProjectSecretBindingDialog'

type ExternalBindingInput = Extract<
  SecretBindingSaveInput,
  { kind: 'aws-secrets-manager' | 'onepassword' }
>

function hostReportsSettings(existing: ProjectSecretBindingSummary): boolean {
  const reported = existing.kind === 'aws-secrets-manager' ? existing.region : existing.account
  return reported !== undefined
}

function withConnectorDefaults(
  input: ExternalBindingInput,
  connectors: ProjectSecretConnectorsConfig | undefined
): ExternalBindingInput {
  if (input.kind === 'aws-secrets-manager') {
    const profile = connectors?.awsSecretsManager?.localProfile
    return profile ? { ...input, profile } : input
  }
  const account = connectors?.onepassword?.account
  return account ? { ...input, account } : input
}

// The host keeps whatever a same-provider write omits; empty strings reset it.
function withoutKeptSettings(input: ExternalBindingInput): ExternalBindingInput {
  return input.kind === 'aws-secrets-manager'
    ? { ...input, region: input.region ?? '', profile: '' }
    : { ...input, account: '' }
}

export async function writeExternalSecretBinding(
  input: ExternalBindingInput,
  args: {
    hostId: ExecutionHostId
    hostLabel: string
    config: ProjectConfig | undefined
    /** A new secret can reuse a name still bound on the host. */
    isNewSecret?: boolean
    t: Translate
  }
): Promise<void> {
  const { hostId, config, t } = args
  // Read fresh: the loaded list may be missing or predate a host update.
  const bindings = await listProjectSecretBindings(input.projectId, hostId)
  const replaced = bindings.find((entry) => entry.name === input.name && entry.kind === input.kind)
  if (replaced && !args.isNewSecret && !hostReportsSettings(replaced)) {
    throw new Error(
      t(
        'settings.project.secrets.hostHidesSettings',
        "Orca on {{host}} is an older version that can't report every setting saved for {{name}}, so saving could lose some. Update Orca there, or clear the value and set it again.",
        { name: input.name, host: args.hostLabel }
      )
    )
  }
  const write = !replaced
    ? withConnectorDefaults(input, config?.secretConnectors)
    : args.isNewSecret
      ? withoutKeptSettings(input)
      : input
  // Push the latest config only to the target host so external-provider binding sees connectors without clobbering sibling hosts.
  if (config) {
    await syncProjectConfigToRemoteHost(input.projectId, config, hostId)
  }
  await setProjectSecretBinding(write, hostId)
}
