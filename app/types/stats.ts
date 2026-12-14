export enum BreakEventType {
  Completed = "COMPLETED",
  // Time away detected because the user was idle, locked the screen or the
  // computer was asleep
  Away = "AWAY",
}

export interface BreakEvent {
  type: BreakEventType;
  // Unix timestamp in milliseconds
  timestamp: number;
  // Not recorded for notification breaks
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
