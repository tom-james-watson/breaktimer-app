import { describe, expect, it, vi } from "vitest";

vi.mock("./presence", () => ({ isDisplaySleepPrevented: () => false }));
vi.mock("./stats", () => ({ saveActivitySession: vi.fn() }));
vi.mock("./store", () => ({ getSettings: vi.fn() }));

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
