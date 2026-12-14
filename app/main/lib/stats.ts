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

// Statistics live in their own file next to the settings file and never leave
// the device.
const statsStore = new Store<StatsData & { retentionDays: number }>({
  name: "statistics",
  defaults: { events: [], activity: [], retentionDays: 30 },
});

// Deletes everything older than the retention period
function pruneStats(): StatsData {
  const cutoff = Date.now() - getRetentionDays() * DAY_MS;
  const events = statsStore.get("events");
  const activity = statsStore.get("activity");
  const keptEvents = events.filter((event) => event.timestamp >= cutoff);
  const keptActivity = activity.filter((session) => session.end >= cutoff);

  if (
    keptEvents.length !== events.length ||
    keptActivity.length !== activity.length
  ) {
    log.info(
      `Pruned statistics [events=${events.length - keptEvents.length}] [activity=${activity.length - keptActivity.length}]`,
    );
    statsStore.set("events", keptEvents);
    statsStore.set("activity", keptActivity);
  }

  return { events: keptEvents, activity: keptActivity };
}

export function recordBreakEvent(
  type: BreakEventType,
  durationMs?: number,
): void {
  const event: BreakEvent = { type, timestamp: Date.now() };
  if (durationMs !== undefined) {
    event.durationMs = Math.round(durationMs);
  }

  statsStore.set("events", [...statsStore.get("events"), event]);
}

// Sessions are identified by their start time, so an ongoing session is
// updated in place
export function saveActivitySession(session: ActivitySession): void {
  const activity = statsStore.get("activity");
  const last = activity[activity.length - 1];

  statsStore.set(
    "activity",
    last?.start === session.start
      ? [...activity.slice(0, -1), session]
      : [...activity, session],
  );
}

export function getStats(): StatsData {
  return pruneStats();
}

export function getRetentionDays(): number {
  return statsStore.get("retentionDays");
}

export function setRetentionDays(retentionDays: number): void {
  log.info(`Set statistics retention [days=${retentionDays}]`);
  statsStore.set("retentionDays", retentionDays);
  pruneStats();
}

export function clearStats(): void {
  log.info("Cleared statistics");
  statsStore.set("events", []);
  statsStore.set("activity", []);
}

export function initStats(): void {
  pruneStats();
  setInterval(pruneStats, PRUNE_INTERVAL_MS);
}
