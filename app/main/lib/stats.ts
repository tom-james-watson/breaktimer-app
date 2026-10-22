import Store from "electron-store";
import log from "electron-log";
import {
  ActivitySession,
  BreakEvent,
  BreakEventType,
  StatsData,
} from "../../types/stats";

const DAY_MS = 24 * 60 * 60 * 1000;
const PRUNE_INTERVAL_MS = 60 * 60 * 1000;
const DEFAULT_RETENTION_DAYS = 30;

// Statistics live in their own file next to the settings file and never leave
// the device.
const statsStore = new Store<StatsData & { retentionDays: number }>({
  name: "statistics",
  defaults: { events: [], activity: [], retentionDays: DEFAULT_RETENTION_DAYS },
});

let pruneInterval: NodeJS.Timeout;

export function filterExpiredEvents(
  events: BreakEvent[],
  retentionDays: number,
  now = Date.now(),
): BreakEvent[] {
  const cutoff = now - retentionDays * DAY_MS;
  return events.filter((event) => event.timestamp >= cutoff);
}

export function filterExpiredActivity(
  activity: ActivitySession[],
  retentionDays: number,
  now = Date.now(),
): ActivitySession[] {
  const cutoff = now - retentionDays * DAY_MS;
  return activity.filter((session) => session.end >= cutoff);
}

export function pruneBreakEvents(): BreakEvent[] {
  const events = statsStore.get("events");
  const retained = filterExpiredEvents(events, getRetentionDays());

  if (retained.length !== events.length) {
    log.info(
      `Pruned break statistics [removed=${events.length - retained.length}]`,
    );
    statsStore.set("events", retained);
  }

  return retained;
}

function pruneActivity(): ActivitySession[] {
  const activity = statsStore.get("activity");
  const retained = filterExpiredActivity(activity, getRetentionDays());

  if (retained.length !== activity.length) {
    statsStore.set("activity", retained);
  }

  return retained;
}

function pruneStats(): void {
  pruneBreakEvents();
  pruneActivity();
}

export function recordBreakEvent(
  type: BreakEventType,
  durationMs?: number,
): void {
  const event: BreakEvent = { type, timestamp: Date.now() };
  if (durationMs !== undefined) {
    event.durationMs = Math.round(durationMs);
  }

  statsStore.set("events", [...pruneBreakEvents(), event]);
}

// Sessions are identified by their start time, so an ongoing session is
// updated in place
export function saveActivitySession(session: ActivitySession): void {
  const activity = pruneActivity();
  const last = activity[activity.length - 1];

  if (last && last.start === session.start) {
    statsStore.set("activity", [...activity.slice(0, -1), { ...session }]);
  } else {
    statsStore.set("activity", [...activity, { ...session }]);
  }
}

export function getStats(): StatsData {
  return { events: pruneBreakEvents(), activity: pruneActivity() };
}

export function getRetentionDays(): number {
  return statsStore.get("retentionDays");
}

export function setRetentionDays(retentionDays: number): void {
  log.info(`Set statistics retention [days=${retentionDays}]`);
  statsStore.set("retentionDays", retentionDays);
  pruneStats();
}

export function clearBreakEvents(): void {
  log.info("Cleared break statistics");
  statsStore.set("events", []);
  statsStore.set("activity", []);
}

export function initStats(): void {
  pruneStats();

  if (pruneInterval) {
    clearInterval(pruneInterval);
  }

  pruneInterval = setInterval(pruneStats, PRUNE_INTERVAL_MS);
}
