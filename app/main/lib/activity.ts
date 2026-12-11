import type { PowerMonitor } from "electron";
import { isInWorkingHours } from "../../types/settings";
import { ActivitySession } from "../../types/stats";
import { isDisplaySleepPrevented } from "./presence";
import { saveActivitySession } from "./stats";
import { getSettings } from "./store";

const TICK_MS = 5 * 1000;
const SAVE_INTERVAL_MS = 60 * 1000;
// Shorter pauses than this are part of the same session
const MIN_GAP_MS = 60 * 1000;

type ActivityMonitor = Pick<
  PowerMonitor,
  "getSystemIdleState" | "getSystemIdleTime"
>;

let powerMonitor: ActivityMonitor;
let current: ActivitySession | null = null;
let lastSaved = 0;
let unsaved = false;
let activityInterval: NodeJS.Timeout;

// Returns the session that `lastInput` belongs to. A gap in input longer than
// `gapMs` (idle, locked or asleep) starts a new session.
export function updateActivitySession(
  session: ActivitySession | null,
  lastInput: number,
  gapMs: number,
): ActivitySession {
  if (!session || lastInput - session.end > gapMs) {
    return { start: lastInput, end: lastInput };
  }

  return { start: session.start, end: Math.max(session.end, lastInput) };
}

function save(now: number): void {
  if (current) {
    saveActivitySession(current);
  }
  lastSaved = now;
  unsaved = false;
}

function tick(): void {
  const now = Date.now();
  // Watching a video call or a video without touching anything counts as
  // activity
  const lastInput = isDisplaySleepPrevented()
    ? now
    : now - powerMonitor.getSystemIdleTime() * 1000;
  const settings = getSettings();
  const gapMs = Math.max(settings.idleResetLengthSeconds * 1000, MIN_GAP_MS);

  // Not counted as activity until the user is back, or outside working hours,
  // so save the session that just ended
  if (
    powerMonitor.getSystemIdleState(1) === "locked" ||
    now - lastInput > gapMs ||
    !isInWorkingHours(now, settings)
  ) {
    if (unsaved) {
      save(now);
    }
    return;
  }

  const next = updateActivitySession(current, lastInput, gapMs);
  const isNewSession = next.start !== current?.start;
  // Coming back from sleep or between ticks skips the branch above, so save
  // the end of the previous session before replacing it
  if (isNewSession && unsaved) {
    save(now);
  }
  current = next;
  unsaved = true;

  if (isNewSession || now - lastSaved >= SAVE_INTERVAL_MS) {
    save(now);
  }
}

export function initActivity(monitor?: ActivityMonitor): void {
  powerMonitor = monitor ?? require("electron").powerMonitor;

  if (activityInterval) {
    clearInterval(activityInterval);
  }

  activityInterval = setInterval(tick, TICK_MS);
}
