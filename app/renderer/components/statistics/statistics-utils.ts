import {
  ActivitySession,
  BreakEvent,
  BreakEventType,
} from "../../../types/stats";

function startOfDay(date: Date): Date {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  return start;
}

function endOfDay(date: Date): Date {
  const end = startOfDay(date);
  end.setDate(end.getDate() + 1);
  return end;
}

// The seven days of the week `weeksAgo` weeks before the one ending today,
// most recent first
export function getWeek(weeksAgo: number, now = new Date()): Date[] {
  return Array.from({ length: 7 }, (_, i) => {
    const day = startOfDay(now);
    day.setDate(day.getDate() - weeksAgo * 7 - i);
    return day;
  });
}

// The oldest week, counted back from the one ending today, that still has
// statistics in it
export function getOldestWeek(retentionDays: number): number {
  return Math.ceil(retentionDays / 7) - 1;
}

export function formatWeek(weeksAgo: number, now = new Date()): string {
  if (weeksAgo === 0) {
    return "Last week";
  }
  const format = (date: Date) =>
    date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const week = getWeek(weeksAgo, now);
  return `${format(week[6])} – ${format(week[0])}`;
}

// Time since the start of `day` as shown on the clock, so that days with a
// daylight saving change line up with the others
export function getTimeOfDay(time: number, day: Date): number {
  const dayStart = startOfDay(day);
  const offsetChangeMinutes =
    dayStart.getTimezoneOffset() - new Date(time).getTimezoneOffset();
  return time - dayStart.getTime() + offsetChangeMinutes * 60 * 1000;
}

export type TimelineKind = "within" | "over" | "taken" | "away";

export interface TimelineSegment {
  kind: TimelineKind;
  // Unix timestamps in milliseconds
  start: number;
  end: number;
}

// Splits a day into time worked within the break interval, time worked past
// it, and breaks. The interval restarts after every break and every time the
// user comes back from being idle, locked or asleep. When `ranges` (the day's
// working hours) are given, only the time within them is kept.
export function getTimeline(
  events: BreakEvent[],
  activity: ActivitySession[],
  day: Date,
  intervalMs: number,
  ranges?: { start: number; end: number }[],
): TimelineSegment[] {
  const dayStart = startOfDay(day).getTime();
  const dayEnd = endOfDay(day).getTime();

  // Earlier builds also saved skipped and snoozed breaks
  const breaks = events
    .filter(
      (event) =>
        event.type === BreakEventType.Completed ||
        event.type === BreakEventType.Away,
    )
    .map((event): TimelineSegment => ({
      kind: event.type === BreakEventType.Completed ? "taken" : "away",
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

  const keep = ranges ?? [{ start: dayStart, end: dayEnd }];

  // Activity outside working hours doesn't count towards the break interval,
  // so the interval starts again at the start of each range. Without ranges,
  // sessions keep their real start so the interval carries over midnight.
  const sessions = activity
    .flatMap((session) =>
      keep
        .filter(({ start, end }) => session.end > start && session.start < end)
        .map(({ start, end }) =>
          ranges
            ? {
                start: Math.max(session.start, start),
                end: Math.min(session.end, end),
              }
            : session,
        ),
    )
    .sort((a, b) => a.start - b.start);

  for (const session of sessions) {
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
      keep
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
