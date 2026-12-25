/** Critically damped, so a target that keeps moving is followed without overshoot or a hitch. */
const STIFFNESS_PER_SECOND = 8
const SETTLED_PX = 0.05
const SETTLED_PX_PER_SECOND = 1

export type NativeChatFollowSpring = { at: number; velocity: number }

export function stepNativeChatFollowSpring(
  { at, velocity }: NativeChatFollowSpring,
  goal: number,
  seconds: number
): NativeChatFollowSpring {
  const gap = at - goal
  const carry = (velocity + STIFFNESS_PER_SECOND * gap) * seconds
  const decay = Math.exp(-STIFFNESS_PER_SECOND * seconds)
  const next = {
    at: goal + (gap + carry) * decay,
    velocity: (velocity - STIFFNESS_PER_SECOND * carry) * decay
  }
  return Math.abs(next.at - goal) < SETTLED_PX && Math.abs(next.velocity) < SETTLED_PX_PER_SECOND
    ? { at: goal, velocity: 0 }
    : next
}
