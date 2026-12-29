// A missing fence is meaningful only after the entire local journal has loaded.
let blocked = false

export function setWorktreeRemovalBlocked(value: boolean): void {
  blocked = value
}

export function worktreeRemovalBlocked(): boolean {
  return blocked
}

export function assertWorktreeRemovalReady(): void {
  if (blocked) {
    throw new Error(
      'Orca could not read workspace deletion records. Check the profile directory and restart Orca before retrying.'
    )
  }
}
