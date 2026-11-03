import { describe, expect, it } from "vitest";
import {
  defaultSettings,
  getWorkingRanges,
  isInWorkingHours,
} from "../../../types/settings";
import { BreakEvent, BreakEventType } from "../../../types/stats";
import {
  countBreakEvents,
  formatWeek,
  getDailyBreakCounts,
  getMaxBreaks,
  getTimeline,
  isWorkday,
  startOfPeriod,
  sumDuration,
} from "./statistics-utils";

const now = new Date(2026, 9, 21, 15, 0);
const at = (day: number, hour: number) =>
  new Date(2026, 9, day, hour, 0).getTime();

const events = [
  { type: BreakEventType.Completed, timestamp: at(21, 9) },
  // Recorded by earlier versions
  { type: "SKIPPED", timestamp: at(21, 11) },
  { type: BreakEventType.Away, timestamp: at(20, 23) },
  { type: BreakEventType.Completed, timestamp: at(19, 0) },
  { type: BreakEventType.Completed, timestamp: at(10, 12) },
  { type: BreakEventType.Away, timestamp: at(21, 13) },
] as BreakEvent[];

describe("countBreakEvents", () => {
  it("counts only events within the period", () => {
    expect(countBreakEvents(events, startOfPeriod(1, now))).toEqual({
      taken: 1,
      away: 1,
    });
    expect(countBreakEvents(events, startOfPeriod(7, now))).toEqual({
      taken: 2,
      away: 2,
    });
  });
});

describe("getDailyBreakCounts", () => {
  it("buckets events by local day, oldest first", () => {
    const daily = getDailyBreakCounts(events, 3, now);

    expect(daily.map((d) => d.date.getDate())).toEqual([19, 20, 21]);
    expect(daily.map((d) => d.counts.taken)).toEqual([1, 0, 1]);
    expect(daily.map((d) => d.counts.away)).toEqual([0, 1, 1]);
  });

  it("counts an earlier week when given its last day", () => {
    const daily = getDailyBreakCounts(events, 7, startOfPeriod(8, now));

    expect(daily.map((d) => d.date.getDate())).toEqual([
      8, 9, 10, 11, 12, 13, 14,
    ]);
    expect(daily.map((d) => d.counts.taken)).toEqual([0, 0, 1, 0, 0, 0, 0]);
  });
});

describe("formatWeek", () => {
  it("names the current week and dates earlier ones", () => {
    const format = (date: Date) =>
      date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    expect(formatWeek(0, 7, now)).toBe("Last week");
    expect(formatWeek(1, 7, now)).toBe(
      `${format(new Date(2026, 9, 8))} – ${format(new Date(2026, 9, 14))}`,
    );
  });
});

describe("getTimeline", () => {
  const min = 60 * 1000;
  const t = (hour: number, minute = 0) =>
    new Date(2026, 9, 21, hour, minute).getTime();
  const simplify = (segments: ReturnType<typeof getTimeline>) =>
    segments.map(({ kind, start, end }) => [kind, start, end]);

  it("keeps only the time within the given ranges", () => {
    const segments = getTimeline(
      [],
      [{ start: t(8), end: t(19) }],
      now,
      24 * 60 * min,
      [
        { start: t(9), end: t(12) },
        { start: t(13), end: t(18) },
      ],
    );

    expect(simplify(segments)).toEqual([
      ["within", t(9), t(12)],
      ["within", t(13), t(18)],
    ]);
  });

  it("ignores work before the workday when timing the break interval", () => {
    const segments = getTimeline(
      [],
      [{ start: t(7), end: t(10) }],
      now,
      55 * min,
      [{ start: t(9), end: t(18) }],
    );

    expect(simplify(segments)).toEqual([
      ["within", t(9), t(9, 55)],
      ["over", t(9, 55), t(10)],
    ]);
  });

  it("marks work past the break interval as over until the next break", () => {
    const segments = getTimeline(
      [
        {
          type: BreakEventType.Completed,
          timestamp: t(10, 30),
          durationMs: 5 * min,
        },
      ],
      [{ start: t(9), end: t(11, 30) }],
      now,
      55 * min,
    );

    expect(simplify(segments)).toEqual([
      ["within", t(9), t(9, 55)],
      ["over", t(9, 55), t(10, 25)],
      ["taken", t(10, 25), t(10, 30)],
      ["within", t(10, 30), t(11, 25)],
      ["over", t(11, 25), t(11, 30)],
    ]);
  });

  it("restarts the interval after time away", () => {
    const segments = getTimeline(
      [{ type: BreakEventType.Away, timestamp: t(10), durationMs: 30 * min }],
      [
        { start: t(9), end: t(9, 30) },
        { start: t(10), end: t(10, 50) },
      ],
      now,
      55 * min,
    );

    expect(sumDuration(segments, "over")).toBe(0);
    expect(sumDuration(segments, "away")).toBe(30 * min);
  });

  it("clips sessions to the selected day", () => {
    const segments = getTimeline(
      [],
      [{ start: t(0) - 30 * min, end: t(0) + 90 * min }],
      now,
      55 * min,
    );

    expect(simplify(segments)).toEqual([
      ["within", t(0), t(0, 25)],
      ["over", t(0, 25), t(1, 30)],
    ]);
  });
});

describe("isWorkday", () => {
  // 24 and 25 October 2026 are a Saturday and a Sunday
  const friday = new Date(2026, 9, 23);
  const saturday = new Date(2026, 9, 24);
  const sunday = new Date(2026, 9, 25);

  it("follows the days enabled in working hours", () => {
    expect(isWorkday(friday, defaultSettings)).toBe(true);
    expect(isWorkday(saturday, defaultSettings)).toBe(false);
    expect(isWorkday(sunday, defaultSettings)).toBe(false);
  });

  it("treats every day as a workday when working hours are off", () => {
    const settings = { ...defaultSettings, workingHoursEnabled: false };
    expect(isWorkday(sunday, settings)).toBe(true);
  });
});

describe("getMaxBreaks", () => {
  const friday = new Date(2026, 9, 23);
  const saturday = new Date(2026, 9, 24);

  it("fits one break interval plus break length into the working hours", () => {
    const settings = {
      ...defaultSettings,
      breakFrequencySeconds: 55 * 60,
      breakLengthSeconds: 5 * 60,
    };
    // Default working hours are 09:00-18:00, so 9 one-hour cycles
    expect(getMaxBreaks(friday, settings)).toBe(9);
    expect(getMaxBreaks(saturday, settings)).toBe(0);
  });
});

describe("working hours", () => {
  // Wednesday, with the default 9:00–18:00 working hours
  const day = new Date(2026, 9, 21);

  it("returns the day's working hours", () => {
    expect(getWorkingRanges(day, defaultSettings)).toEqual([
      { start: at(21, 9), end: at(21, 18) },
    ]);
    expect(getWorkingRanges(new Date(2026, 9, 24), defaultSettings)).toEqual(
      [],
    );
    expect(
      getWorkingRanges(day, { ...defaultSettings, workingHoursEnabled: false }),
    ).toEqual([{ start: at(21, 0), end: at(22, 0) }]);
  });

  it("checks whether a time is within working hours", () => {
    expect(isInWorkingHours(at(21, 9), defaultSettings)).toBe(true);
    expect(isInWorkingHours(at(21, 8), defaultSettings)).toBe(false);
    expect(isInWorkingHours(at(21, 19), defaultSettings)).toBe(false);
    expect(isInWorkingHours(at(24, 12), defaultSettings)).toBe(false);
  });

  it("ends ranges saved past midnight with the day", () => {
    const settings = {
      ...defaultSettings,
      workingHoursWednesday: {
        enabled: true,
        ranges: [{ fromMinutes: 7 * 60, toMinutes: 24 * 60 + 29 }],
      },
    };
    expect(getWorkingRanges(day, settings)).toEqual([
      { start: at(21, 7), end: at(22, 0) },
    ]);
  });
});
