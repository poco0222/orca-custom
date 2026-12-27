import type { Automation } from '../automation-definition'
import { isKnownTimeZone } from './automation-schedule-calendar'
import { nextAutomationOccurrenceAfter } from './automation-schedule-occurrences'

/** Hourly and daily schedules land on :00 on every desktop at once; each starts up to this much later. */
export const MAX_SCHEDULE_SPREAD_MS = 3 * 60 * 1000

/** Schedules closer together than this keep their exact minute; only the :00-style cadences pile up. */
const MIN_SPREAD_GAP_MS = 15 * 60 * 1000

/** How long after its time a scheduled run is still starting on time: its spread plus one 60 s tick. */
export const SCHEDULED_START_WINDOW_MS = MAX_SCHEDULE_SPREAD_MS + 60 * 1000

let previousSchedule:
  | {
      rrule: string
      dtstart: number
      occurrence: number
      timezone: string
      gapMs?: number
    }
  | undefined

/**
 * How long after `occurrence` this automation's scheduled run starts, fixed by its id. `timezone`
 * is the zone its schedule is read in (undefined: this host's clock), as for its occurrences.
 */
export function automationScheduleSpreadMs(
  automation: Pick<Automation, 'id' | 'rrule' | 'dtstart'>,
  occurrence: number,
  timezone: string | undefined
): number {
  let gapMs: number
  try {
    const previous = previousSchedule
    previousSchedule = undefined
    const { rrule, dtstart } = automation
    // Only check zone eligibility once a schedule repeats. Local clocks can change between calls.
    const repeated =
      timezone &&
      previous?.timezone === timezone &&
      previous.rrule === rrule &&
      previous.dtstart === dtstart &&
      previous.occurrence === occurrence &&
      timezone !== Intl.DateTimeFormat().resolvedOptions().timeZone
    if (repeated && previous.gapMs !== undefined) {
      gapMs = previous.gapMs
      previousSchedule = previous
    } else {
      gapMs = nextAutomationOccurrenceAfter(rrule, dtstart, occurrence, timezone) - occurrence
      if (timezone) {
        previousSchedule = { rrule, dtstart, occurrence, timezone }
        if (repeated && isKnownTimeZone(timezone)) {
          previousSchedule.gapMs = gapMs
        }
      }
    }
  } catch {
    return 0
  }
  return gapMs >= MIN_SPREAD_GAP_MS
    ? Math.floor(idFraction(automation.id) * MAX_SCHEDULE_SPREAD_MS)
    : 0
}

/** A next run whose time passed within the start window is starting now, not overdue. */
export function shownNextRunAt(nextRunAt: number, now: number): number {
  return nextRunAt <= now && now - nextRunAt <= SCHEDULED_START_WINDOW_MS ? now : nextRunAt
}

/** FNV-1a of the id with a murmur3 finalizer, so ids differing in one character still spread; in [0, 1). */
function idFraction(id: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < id.length; index += 1) {
    hash ^= id.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  hash ^= hash >>> 16
  hash = Math.imul(hash, 0x85ebca6b)
  hash ^= hash >>> 13
  hash = Math.imul(hash, 0xc2b2ae35)
  hash ^= hash >>> 16
  return (hash >>> 0) / 0x1_0000_0000
}
