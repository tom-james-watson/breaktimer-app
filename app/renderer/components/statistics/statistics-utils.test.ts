import { describe, expect, it } from "vitest";
import { BreakEvent, BreakEventType } from "../../../types/stats";
import {
  countBreakEvents,
  getDailyBreakCounts,
  startOfPeriod,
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
});
