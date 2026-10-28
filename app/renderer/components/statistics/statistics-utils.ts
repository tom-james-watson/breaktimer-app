import { daysConfig, Settings } from "../../../types/settings";
import {
  ActivitySession,
  BreakEvent,
  BreakEventType,
} from "../../../types/stats";

export interface BreakCounts {
  taken: number;
  away: number;
}

export interface DailyBreakCounts {
  date: Date;
  counts: BreakCounts;
}

const emptyCounts = (): BreakCounts => ({ taken: 0, away: 0 });

// Events of types that are no longer recorded have no key and are ignored
const countKeys: Record<string, keyof BreakCounts | undefined> = {
  [BreakEventType.Completed]: "taken",
  [BreakEventType.Away]: "away",
};

// Days switched off in the working hours settings. Every day is a workday when
// working hours are disabled.
export function isWorkday(date: Date, settings: Settings): boolean {
  if (!settings.workingHoursEnabled) {
    return true;
  }
  // daysConfig starts on Monday, getDay() on Sunday
  return settings[daysConfig[(date.getDay() + 6) % 7].key].enabled;
}

// The most breaks BreakTimer could prompt for on a day: one per break interval
// plus break length within that day's working hours
export function getMaxBreaks(date: Date, settings: Settings): number {
  let workingSeconds = 24 * 60 * 60;
  if (settings.workingHoursEnabled) {
    const { enabled, ranges } =
      settings[daysConfig[(date.getDay() + 6) % 7].key];
    workingSeconds = enabled
      ? ranges.reduce(
          (sum, { fromMinutes, toMinutes }) =>
            sum + (toMinutes - fromMinutes) * 60,
          0,
        )
      : 0;
  }
  const cycleSeconds =
    settings.breakFrequencySeconds + settings.breakLengthSeconds;
  return cycleSeconds > 0 ? Math.floor(workingSeconds / cycleSeconds) : 0;
}

export function startOfDay(date: Date): Date {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  return start;
}

// Start of the local day `days - 1` days ago, so that `days = 1` means today.
export function startOfPeriod(days: number, now = new Date()): Date {
  const start = startOfDay(now);
  start.setDate(start.getDate() - (days - 1));
  return start;
}

export function countBreakEvents(
  events: BreakEvent[],
  since: Date,
  until?: Date,
): BreakCounts {
  const counts = emptyCounts();
  for (const event of events) {
    if (event.timestamp < since.getTime()) continue;
    if (until && event.timestamp >= until.getTime()) continue;
    const key = countKeys[event.type];
    if (key) counts[key]++;
  }
  return counts;
}

export function getDailyBreakCounts(
  events: BreakEvent[],
  days: number,
  now = new Date(),
): DailyBreakCounts[] {
  const result: DailyBreakCounts[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = startOfPeriod(i + 1, now);
    const next = new Date(date);
    next.setDate(next.getDate() + 1);
    result.push({ date, counts: countBreakEvents(events, date, next) });
  }
  return result;
}

export type TimelineKind = "within" | "over" | "taken" | "away";

export interface TimelineSegment {
  kind: TimelineKind;
  // Unix timestamps in milliseconds
  start: number;
  end: number;
}

export function endOfDay(date: Date): Date {
  const end = startOfDay(date);
  end.setDate(end.getDate() + 1);
  return end;
}

// Splits a day into time worked within the break interval, time worked past
// it, and breaks. The interval restarts after every break and every time the
// user comes back from being idle, locked or asleep. Only the time within
// `ranges` (usually the day's working hours) is kept.
export function getTimeline(
  events: BreakEvent[],
  activity: ActivitySession[],
  day: Date,
  intervalMs: number,
  ranges?: { start: number; end: number }[],
): TimelineSegment[] {
  const dayStart = startOfDay(day).getTime();
  const dayEnd = endOfDay(day).getTime();
  const overlapsDay = ({ start, end }: { start: number; end: number }) =>
    end >= dayStart && start < dayEnd;

  const breaks = events
    .filter(
      (event) =>
        event.type === BreakEventType.Completed ||
        event.type === BreakEventType.Away,
    )
    .map((event) => ({
      kind: (event.type === BreakEventType.Completed
        ? "taken"
        : "away") as TimelineKind,
      start: event.timestamp - (event.durationMs ?? 0),
      end: event.timestamp,
    }))
    .sort((a, b) => a.start - b.start);

  const segments: TimelineSegment[] = [];

  const addWork = (start: number, end: number, sessionStart: number) => {
    const lastReset = breaks.reduce(
      (latest, b) => (b.end <= start ? Math.max(latest, b.end) : latest),
      sessionStart,
    );
    const limit = lastReset + intervalMs;
    if (start < limit) {
      segments.push({ kind: "within", start, end: Math.min(end, limit) });
    }
    if (end > limit) {
      segments.push({ kind: "over", start: Math.max(start, limit), end });
    }
  };

  for (const session of [...activity].sort((a, b) => a.start - b.start)) {
    if (!overlapsDay(session)) continue;

    // Breaks are cut out of the time worked
    let cursor = session.start;
    for (const b of breaks) {
      if (b.end <= cursor || b.start >= session.end) continue;
      if (b.start > cursor) addWork(cursor, b.start, session.start);
      cursor = Math.max(cursor, b.end);
    }
    if (cursor < session.end) addWork(cursor, session.end, session.start);
  }

  segments.push(...breaks);

  return segments
    .flatMap((segment) =>
      (ranges ?? [{ start: dayStart, end: dayEnd }])
        .filter(({ start, end }) => segment.end > start && segment.start < end)
        .map(({ start, end }) => ({
          ...segment,
          start: Math.max(segment.start, start),
          end: Math.min(segment.end, end),
        })),
    )
    .sort((a, b) => a.start - b.start);
}

export function sumDuration(
  segments: TimelineSegment[],
  kind: TimelineKind,
): number {
  return segments
    .filter((segment) => segment.kind === kind)
    .reduce((sum, { start, end }) => sum + end - start, 0);
}

export function formatDuration(ms: number): string {
  const totalMinutes = Math.round(ms / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}
