export async function getStatus(): Promise<{ connected: false; sites: { id: string }[] }> {
  return { connected: false, sites: [] }
}
