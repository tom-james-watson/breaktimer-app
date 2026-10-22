export enum BreakEventType {
  Completed = "COMPLETED",
  // Break auto-detected because the user was idle or the computer was asleep
  Away = "AWAY",
}

export interface BreakEvent {
  type: BreakEventType;
  // Unix timestamp in milliseconds
  timestamp: number;
  // Only recorded for breaks that were actually started
  durationMs?: number;
}

export const statsRetentionDayOptions = [7, 14, 30, 90, 180, 365];

// A period of continuous keyboard or mouse activity
export interface ActivitySession {
  // Unix timestamps in milliseconds
  start: number;
  end: number;
}

export interface StatsData {
  events: BreakEvent[];
  activity: ActivitySession[];
}
