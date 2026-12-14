import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings } from "../../types/settings";

const saveActivitySession = vi.hoisted(() => vi.fn());

vi.mock("./presence", () => ({ isDisplaySleepPrevented: () => false }));
vi.mock("./stats", () => ({ saveActivitySession }));
vi.mock("./store", () => ({
  getSettings: () => ({ ...defaultSettings, workingHoursEnabled: false }),
}));

describe("updateActivitySession", () => {
  it("extends the session, or starts a new one after a long gap", async () => {
    const { updateActivitySession } = await import("./activity.js");
    const gap = 60 * 1000;

    const first = updateActivitySession(null, 1000, gap);
    expect(first).toEqual({ start: 1000, end: 1000 });

    const extended = updateActivitySession(first, 1000 + gap, gap);
    expect(extended).toEqual({ start: 1000, end: 1000 + gap });

    expect(updateActivitySession(extended, 2000 + 2 * gap, gap)).toEqual({
      start: 2000 + 2 * gap,
      end: 2000 + 2 * gap,
    });
  });
});

describe("activity tracking", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("saves the end of a session that ends while asleep", async () => {
    const start = new Date(2026, 7, 24, 10).getTime();
    vi.setSystemTime(start);
    const { initActivity } = await import("./activity.js");
    initActivity({
      getSystemIdleState: () => "active",
      getSystemIdleTime: () => 0,
    });
    vi.advanceTimersByTime(30 * 1000);

    // Timers don't fire while asleep
    const wake = start + 10 * 60 * 1000;
    vi.setSystemTime(wake);
    vi.advanceTimersByTime(5 * 1000);

    expect(saveActivitySession.mock.calls).toEqual([
      [{ start: start + 5 * 1000, end: start + 5 * 1000 }],
      [{ start: start + 5 * 1000, end: start + 30 * 1000 }],
      [{ start: wake + 5 * 1000, end: wake + 5 * 1000 }],
    ]);
  });
});
