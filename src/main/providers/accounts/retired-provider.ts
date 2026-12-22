export function rejectRetiredProvider(): never {
  throw new Error('This provider is unavailable in Orca Custom.')
}
