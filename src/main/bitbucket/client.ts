export type BitbucketAuthStatus = {
  configured: boolean
  authenticated: boolean
  account: string | null
}

export async function getBitbucketAuthStatus(): Promise<BitbucketAuthStatus> {
  return { configured: false, authenticated: false, account: null }
}
