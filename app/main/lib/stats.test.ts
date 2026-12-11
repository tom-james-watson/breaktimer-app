import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BreakEventType } from "../../types/stats";

vi.mock("electron-log", () => ({ default: { info: vi.fn() } }));
// Stores a JSON copy in memory, like the file electron-store writes
vi.mock("electron-store", () => ({
  default: class {
    json: string;
    constructor({ defaults }: { defaults: object }) {
      this.json = JSON.stringify(defaults);
    }
    get(key: string) {
      return JSON.parse(this.json)[key];
    }
    set(key: string, value: unknown) {
      this.json = JSON.stringify({ ...JSON.parse(this.json), [key]: value });
    }
  },
}));

const day = 24 * 60 * 60 * 1000;
const now = new Date(2026, 7, 24, 10).getTime();

describe("statistics", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    vi.resetModules();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("records break events", async () => {
    const stats = await import("./stats.js");

    stats.recordBreakEvent(BreakEventType.Completed, 59_999.6);
    stats.recordBreakEvent(BreakEventType.Completed);

    expect(stats.getStats().events).toEqual([
      { type: BreakEventType.Completed, timestamp: now, durationMs: 60_000 },
      { type: BreakEventType.Completed, timestamp: now },
    ]);
  });

  it("updates the ongoing activity session in place", async () => {
    const stats = await import("./stats.js");

    stats.saveActivitySession({ start: now, end: now });
    stats.saveActivitySession({ start: now, end: now + 1000 });
    stats.saveActivitySession({ start: now + 5000, end: now + 5000 });

    expect(stats.getStats().activity).toEqual([
      { start: now, end: now + 1000 },
      { start: now + 5000, end: now + 5000 },
    ]);
  });

  it("deletes statistics older than the retention period", async () => {
    const stats = await import("./stats.js");
    vi.setSystemTime(now - 31 * day);
    stats.recordBreakEvent(BreakEventType.Away, 1000);
    stats.saveActivitySession({ start: now - 31 * day, end: now - 31 * day });
    vi.setSystemTime(now - 10 * day);
    stats.recordBreakEvent(BreakEventType.Away, 1000);
    stats.saveActivitySession({ start: now - 10 * day, end: now - 10 * day });
    vi.setSystemTime(now);

    expect(stats.getStats()).toEqual({
      events: [
        {
          type: BreakEventType.Away,
          timestamp: now - 10 * day,
          durationMs: 1000,
        },
      ],
      activity: [{ start: now - 10 * day, end: now - 10 * day }],
    });

    stats.setRetentionDays(7);
    expect(stats.getStats()).toEqual({ events: [], activity: [] });
  });

  it("clears everything", async () => {
    const stats = await import("./stats.js");
    stats.recordBreakEvent(BreakEventType.Completed);
    stats.saveActivitySession({ start: now, end: now });

    stats.clearStats();

    expect(stats.getStats()).toEqual({ events: [], activity: [] });
    expect(stats.getRetentionDays()).toBe(30);
  });
});
