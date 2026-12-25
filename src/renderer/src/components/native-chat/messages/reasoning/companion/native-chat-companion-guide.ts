import { NativeChatCompanionWalk } from './native-chat-companion-walk'

export type NativeChatCompanionWish = {
  /** False while no turn runs or its line is another kind of row. */
  active: boolean
  /** The last line's place for the orb. */
  tailSlot: HTMLElement | null
  /** It may stand on a running tool's row instead. */
  followsTools: boolean
}

type Place = 'tail' | 'tool'
type Stand = { place: Place; slot: HTMLElement }
/** Not there, there but unseen, or on screen. */
export type NativeChatCompanionPresence = 'gone' | 'held' | 'moving'

const ACTIVE_TOOL_SLOT = '[data-flow-tool-slot="active"]'
const REVEALING = '[data-flow-revealing="true"]'
const REPLY_ACTIONS = '[data-native-chat-reply-actions]'
/** A row that is already settling again isn't worth walking to. */
const TO_TOOL_MS = 60
/** The next call often starts right after the last one ends. */
const TO_TAIL_MS = 140
const REST_MS = 320
const LEAVE_MS = 240

/** Decides where one transcript's orb stands and when it moves, from marks its rows carry. */
export class NativeChatCompanionGuide {
  private readonly walk: NativeChatCompanionWalk
  private readonly resize = new ResizeObserver(() => this.keepPlace())
  private readonly marks = new MutationObserver(() => this.decide())
  private readonly rows = new MutationObserver(() => this.decide())
  /** The orb itself, while it shows: out of view nothing about it moves. */
  private readonly ownSight = new IntersectionObserver((entries) => {
    this.inSight = entries.at(-1)?.isIntersecting === true
    this.refreshRunning()
  })
  /** A tool's row can scroll away while its output is read; the orb then waits at the last line. */
  private readonly sight = new IntersectionObserver((entries) => {
    this.toolInSight = entries.at(-1)?.isIntersecting === true
    this.decide()
  })
  private toolSlot: HTMLElement | null = null
  private toolInSight = true
  private occupied: HTMLElement | null = null
  private window: HTMLElement | null = null
  private wish: NativeChatCompanionWish = { active: false, tailSlot: null, followsTools: false }
  private stand: Stand | null = null
  /** On screen, perhaps still finishing a reply whose turn already ended. */
  private shown = false
  private pending: { place: Place; since: number } | null = null
  private timer: number | undefined
  private movedAt = Number.NEGATIVE_INFINITY
  private fade: Animation | null = null
  /** After the turn: the reply's first action, else the tool's row, whose place the orb keeps until it is gone. */
  private leavingTo: Element | null = null
  /** The pane and window are on screen. */
  private awake = true
  private inSight = true
  /** Both of the above. */
  private running = true
  /** An orb there with the transcript's first drawing has been there all along: it doesn't fade in. */
  private opened = false

  constructor(
    private readonly node: HTMLElement,
    origin: HTMLElement,
    private readonly column: HTMLElement,
    scroller: HTMLElement,
    private readonly onPlace: (place: Place) => void,
    private readonly onPresence: (presence: NativeChatCompanionPresence) => void
  ) {
    this.walk = new NativeChatCompanionWalk(node, origin, scroller)
    this.resize.observe(column)
    this.resize.observe(scroller)
  }

  setWish(wish: NativeChatCompanionWish): void {
    this.wish = wish
    this.watchWindow()
    this.decide()
    this.opened = true
  }

  setStill(still: boolean): void {
    this.walk.still = still
  }

  /** False while nobody can see the transcript. */
  setAwake(awake: boolean): void {
    this.awake = awake
    this.refreshRunning()
  }

  private refreshRunning(): void {
    const running = this.awake && this.inSight
    if (running === this.running) {
      return
    }
    if (running) {
      // While still away, so it is in place before anything moves again.
      this.decide()
    }
    this.running = running
    this.walk.setAway(!running)
    this.report()
    if (running) {
      return
    }
    if (this.fade) {
      this.vanish()
    }
    this.decide()
  }

  dispose(): void {
    window.clearTimeout(this.timer)
    this.resize.disconnect()
    this.marks.disconnect()
    this.rows.disconnect()
    this.sight.disconnect()
    this.ownSight.disconnect()
    this.occupy(null)
    // Its end would hide the node from the guide that follows this one.
    this.fade?.cancel()
    this.walk.stop()
  }

  private report(): void {
    this.onPresence(!this.shown ? 'gone' : this.running ? 'moving' : 'held')
  }

  private watchWindow(): void {
    if (this.window?.isConnected) {
      return
    }
    if (this.window) {
      this.resize.unobserve(this.window)
      this.marks.disconnect()
      this.rows.disconnect()
    }
    this.window = this.column.querySelector<HTMLElement>('[data-native-chat-window]')
    if (this.window) {
      this.resize.observe(this.window)
      this.rows.observe(this.window, { childList: true })
      this.marks.observe(this.window, {
        subtree: true,
        attributes: true,
        attributeFilter: ['data-flow-tool-slot', 'data-flow-revealing']
      })
    }
  }

  private findToolSlot(): HTMLElement | null {
    const found = this.wish.followsTools
      ? ([...(this.window?.querySelectorAll<HTMLElement>(ACTIVE_TOOL_SLOT) ?? [])].at(-1) ?? null)
      : null
    if (found !== this.toolSlot) {
      this.sight.disconnect()
      this.toolSlot = found
      this.toolInSight = true
      if (found) {
        this.sight.observe(found)
      }
    }
    return this.toolInSight ? found : null
  }

  private decide(): void {
    window.clearTimeout(this.timer)
    const { active, tailSlot } = this.wish
    if (!active) {
      this.pending = null
      this.findToolSlot()
      this.finish()
      return
    }
    const tool = this.findToolSlot()
    const slot = tool ?? tailSlot
    if (!slot) {
      return
    }
    const next: Stand = { place: tool ? 'tool' : 'tail', slot }
    const { stand } = this
    if (!this.shown || !stand) {
      this.appear(next)
      return
    }
    if (next.place === stand.place) {
      this.pending = null
      this.settle(next)
      return
    }
    const now = performance.now()
    if (this.pending?.place !== next.place) {
      this.pending = { place: next.place, since: now }
    }
    const pause = next.place === 'tool' ? TO_TOOL_MS : TO_TAIL_MS
    const wait = Math.max(this.pending.since + pause, this.movedAt + REST_MS) - now
    // Nothing left to stand on, or nobody to see it: go at once.
    if (wait > 0 && this.running && stand.slot.isConnected) {
      this.timer = window.setTimeout(() => this.decide(), wait)
      return
    }
    this.pending = null
    this.movedAt = now
    this.settle(next)
  }

  private settle(next: Stand): void {
    const placed = this.stand?.place
    this.stand = next
    this.occupy(next.place === 'tool' ? next.slot : null)
    this.walk.to(next.slot)
    if (placed !== next.place) {
      this.onPlace(next.place)
    }
  }

  private appear(next: Stand): void {
    // A new turn takes over the orb of the reply before it while it still shows.
    const lingering = this.shown && this.fade === null
    if (!this.shown) {
      this.inSight = true
      this.running = this.awake
      this.walk.setAway(!this.running)
      this.ownSight.observe(this.node)
    }
    this.fade?.cancel()
    this.fade = null
    this.leavingTo = null
    this.shown = true
    this.node.hidden = false
    this.stand = next
    this.occupy(next.place === 'tool' ? next.slot : null)
    this.report()
    if (lingering) {
      this.walk.to(next.slot)
    } else {
      this.walk.place(next.slot, this.opened)
    }
    this.onPlace(next.place)
  }

  /** The turn is over; the orb leaves once its reply's last word has cleared. */
  private finish(): void {
    if (!this.shown || this.fade) {
      return
    }
    this.stand = null
    // Still on a tool's row, it keeps its icon hidden until it is gone.
    this.leavingTo ??= this.occupied
    const revealing = this.window?.querySelector(REVEALING)
    if (revealing) {
      this.keepUnderReply(revealing)
      return
    }
    if (this.walk.still || !this.running || typeof this.node.animate !== 'function') {
      this.vanish()
      return
    }
    const fade = this.node.animate({ opacity: 0 }, { duration: LEAVE_MS, easing: 'ease-out' })
    fade.addEventListener('finish', () => this.vanish())
    this.fade = fade
  }

  private vanish(): void {
    this.occupy(null)
    this.walk.stop()
    this.leavingTo = null
    this.fade?.cancel()
    this.fade = null
    this.shown = false
    this.ownSight.disconnect()
    this.node.hidden = true
    this.report()
  }

  private keepUnderReply(revealing: Element): void {
    const actions = revealing
      .closest('[data-native-chat-row-key]')
      ?.querySelector(`${REPLY_ACTIONS} button`)
    if (actions) {
      this.occupy(null)
      this.leavingTo = actions
    }
    this.keepPlace()
  }

  private keepPlace(): void {
    const slot = this.stand?.slot ?? this.leavingTo
    if (slot?.isConnected) {
      this.walk.to(slot)
    }
  }

  private occupy(slot: HTMLElement | null): void {
    if (slot !== this.occupied) {
      this.occupied?.removeAttribute('data-flow-occupied')
      slot?.setAttribute('data-flow-occupied', 'true')
      this.occupied = slot
    }
  }
}
