import { describe, expect, it } from "vitest";
import { parseDisplaySleepPrevented } from "./presence";

const assertions = (count: number) => `2026-11-03 08:44:35 -0700
Assertion status system-wide:
   BackgroundTask                 0
   UserIsActive                   1
   PreventUserIdleDisplaySleep    ${count}
   PreventUserIdleSystemSleep     1
Listed by owning process:
   pid 411(powerd): [0x00026877000180b8] 01:24:14 PreventUserIdleSystemSleep named: "Powerd - Prevent sleep while display is on"
`;

describe("parseDisplaySleepPrevented", () => {
  it("reads the system-wide display sleep assertion count", () => {
    expect(parseDisplaySleepPrevented(assertions(1))).toBe(true);
    expect(parseDisplaySleepPrevented(assertions(0))).toBe(false);
    expect(parseDisplaySleepPrevented("")).toBe(false);
  });
});
