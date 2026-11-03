import { PowerMonitor } from "electron";
import log from "electron-log";
import moment from "moment";
import { BreakTime } from "../../types/breaks";
import { IpcChannel } from "../../types/ipc";
import {
  DayConfig,
  NotificationType,
  Settings,
  SoundType,
} from "../../types/settings";
import { BreakEventType } from "../../types/stats";
import { sendIpc } from "./ipc";
import { showNotification } from "./notifications";
import { isDisplaySleepPrevented } from "./presence";
import { recordBreakEvent } from "./stats";
import { getSettings } from "./store";
import { buildTray } from "./tray";
import { createBreakWindows } from "./windows";

// Helper function to strip HTML tags from text
function stripHtml(html: string): string {
  // First convert <br> tags to spaces
  return html
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .trim();
}

type SystemIdleMonitor = Pick<PowerMonitor, "getSystemIdleState">;

let powerMonitor: SystemIdleMonitor;
let breakTime: BreakTime = null;
let havingBreak = false;
let postponedCount = 0;
let idleStart: Date | null = null;
let lockStart: Date | null = null;
// Start of time away (locked or asleep) that is recorded once the user is back
let awayStart: Date | null = null;
// End of the last time away that was handled, so overlapping idle and lock
// periods are only counted once
let lastAwayEnd: Date | null = null;
let lastTick: Date | null = null;
let startedFromTray = false;

let lastCompletedBreakTime: Date | null = new Date();
let currentBreakStartTime: Date | null = null;

export function getBreakTime(): BreakTime {
  return breakTime;
}

export function getBreakLengthSeconds(): number {
  const settings: Settings = getSettings();
  return settings.breakLengthSeconds;
}

export function getTimeSinceLastBreak(): number | null {
  const now = moment();
  const lastBreak = moment(lastCompletedBreakTime);
  return now.diff(lastBreak, "seconds");
}

export function getTimeSinceLastCompletedBreak(): number | null {
  const now = moment();
  const lastBreak = moment(lastCompletedBreakTime);
  return now.diff(lastBreak, "seconds");
}

export function startBreakTracking(): void {
  currentBreakStartTime = new Date();
}

export function resetTimeSinceLastBreak(context: string): void {
  lastCompletedBreakTime = new Date();
  log.info(context);
  buildTray();
}

function markBreakCompleted(context: string): void {
  resetTimeSinceLastBreak(context);
  currentBreakStartTime = null;
}

export function completeBreakTracking(breakDurationMs: number): void {
  if (!currentBreakStartTime) return;

  const settings = getSettings();
  const requiredDurationMs = settings.breakLengthSeconds * 1000;
  const halfRequiredDuration = requiredDurationMs / 2;

  if (breakDurationMs >= halfRequiredDuration) {
    // Breaks started from the tray can fall outside working hours
    if (checkInWorkingHours()) {
      recordBreakEvent(BreakEventType.Completed, breakDurationMs);
    }
    markBreakCompleted(
      `Break completed [duration=${Math.round(
        breakDurationMs / 1000,
      )}s] [required=${settings.breakLengthSeconds}s]`,
    );
  } else {
    log.info(
      `Break too short [duration=${Math.round(
        breakDurationMs / 1000,
      )}s] [required=${settings.breakLengthSeconds}s]`,
    );
  }

  currentBreakStartTime = null;
}

// Only count time away that started and ended within working hours on the same
// day, so that evenings, nights and weekends don't show up as breaks.
function recordAwayBreak(from: Date): void {
  const settings = getSettings();
  const start = moment(from);
  const end = moment();

  const overlapsHandled = lastAwayEnd !== null && from < lastAwayEnd;
  lastAwayEnd = end.toDate();

  if (
    overlapsHandled ||
    !start.isSame(end, "day") ||
    !checkInWorkingHoursAt(start, settings) ||
    !checkInWorkingHoursAt(end, settings)
  ) {
    return;
  }

  recordBreakEvent(BreakEventType.Away, end.diff(start));
}

function markAway(start: Date): void {
  if (!awayStart || start < awayStart) {
    awayStart = start;
  }
}

function zeroPad(n: number) {
  const nStr = String(n);
  return nStr.length === 1 ? `0${nStr}` : nStr;
}

function getSecondsFromSettings(seconds: number): number {
  return seconds || 1; // can't be 0
}

function getIdleResetSeconds(): number {
  const settings: Settings = getSettings();
  return getSecondsFromSettings(settings.idleResetLengthSeconds);
}

function getBreakSeconds(): number {
  const settings: Settings = getSettings();
  return getSecondsFromSettings(settings.breakFrequencySeconds);
}

function createIdleNotification() {
  const settings: Settings = getSettings();

  if (!settings.idleResetEnabled || idleStart === null) {
    return;
  }

  let idleSeconds = Number(((+new Date() - +idleStart) / 1000).toFixed(0));
  let idleMinutes = 0;
  let idleHours = 0;

  if (idleSeconds > 60) {
    idleMinutes = Math.floor(idleSeconds / 60);
    idleSeconds -= idleMinutes * 60;
  }

  if (idleMinutes > 60) {
    idleHours = Math.floor(idleMinutes / 60);
    idleMinutes -= idleHours * 60;
  }

  if (settings.idleResetNotification) {
    showNotification(
      "Break automatically detected",
      `Away for ${zeroPad(idleHours)}:${zeroPad(idleMinutes)}:${zeroPad(
        idleSeconds,
      )}`,
    );
  }
}

export function scheduleNextBreak(isPostpone = false): void {
  const settings: Settings = getSettings();

  if (idleStart) {
    createIdleNotification();
    recordAwayBreak(idleStart);
    idleStart = null;
    postponedCount = 0;

    resetTimeSinceLastBreak("Break auto-detected via idle reset");
  }

  const seconds = isPostpone
    ? settings.postponeLengthSeconds
    : settings.breakFrequencySeconds;

  breakTime = moment().add(seconds, "seconds");

  log.info(
    `Scheduling next break [isPostpone=${isPostpone}] [seconds=${seconds}] [postponeLength=${settings.postponeLengthSeconds}] [frequency=${settings.breakFrequencySeconds}] [scheduledFor=${breakTime.format("HH:mm:ss")}]`,
  );

  buildTray();
}

export function endPopupBreak(): void {
  if (currentBreakStartTime) {
    const breakDurationMs = Date.now() - currentBreakStartTime.getTime();
    completeBreakTracking(breakDurationMs);
  }

  log.info("Break ended");
  const existingBreakTime = breakTime;
  const now = moment();
  havingBreak = false;
  startedFromTray = false;

  // If there's no future break scheduled, create a normal break
  if (!existingBreakTime || existingBreakTime <= now) {
    postponedCount = 0;
    breakTime = null;
    scheduleNextBreak();
  }
  // If there's already a future break scheduled (from snooze/skip), keep it

  buildTray();
}

export function getAllowPostpone(): boolean {
  const settings = getSettings();
  return !settings.postponeLimit || postponedCount < settings.postponeLimit;
}

export function postponeBreak(action = "snoozed"): void {
  postponedCount++;
  havingBreak = false;
  log.info(`Break ${action} [count=${postponedCount}]`);

  if (action === "skipped") {
    log.info("Creating break with normal frequency");
    scheduleNextBreak();
  } else {
    log.info("Creating break with postpone length");
    scheduleNextBreak(true);
  }
}

function doBreak(): void {
  havingBreak = true;

  const settings: Settings = getSettings();
  log.info(`Break started [type=${settings.notificationType}]`);

  if (
    settings.notificationType === NotificationType.Notification ||
    settings.immediatelyStartBreaks ||
    startedFromTray
  ) {
    startBreakTracking();
  }

  if (settings.notificationType === NotificationType.Notification) {
    showNotification("Time for a break!", stripHtml(settings.breakMessage));
    if (settings.soundType !== SoundType.None) {
      sendIpc(
        IpcChannel.SoundStartPlay,
        settings.soundType,
        settings.breakSoundVolume,
      );
    }
    if (checkInWorkingHours()) {
      recordBreakEvent(BreakEventType.Completed);
    }
    markBreakCompleted("Break completed [type=notification]");
    havingBreak = false;
    scheduleNextBreak();
  }

  if (settings.notificationType === NotificationType.Popup) {
    createBreakWindows();
  }

  buildTray();
}

function checkInWorkingHoursAt(
  now: moment.Moment,
  settings: Settings,
): boolean {
  if (!settings.workingHoursEnabled) {
    return true;
  }

  const currentMinutes = now.hours() * 60 + now.minutes();
  const dayOfWeek = now.day();

  const dayMap: { [key: number]: DayConfig["key"] } = {
    0: "workingHoursSunday",
    1: "workingHoursMonday",
    2: "workingHoursTuesday",
    3: "workingHoursWednesday",
    4: "workingHoursThursday",
    5: "workingHoursFriday",
    6: "workingHoursSaturday",
  };

  const todaySettings = settings[dayMap[dayOfWeek]];

  if (!todaySettings.enabled) {
    return false;
  }

  return todaySettings.ranges.some(
    (range) =>
      currentMinutes >= range.fromMinutes && currentMinutes <= range.toMinutes,
  );
}

export function checkInWorkingHours(): boolean {
  return checkInWorkingHoursAt(moment(), getSettings());
}

enum IdleState {
  Active = "active",
  Idle = "idle",
  Locked = "locked",
  Unknown = "unknown",
}

export function checkIdle(): boolean {
  const settings: Settings = getSettings();

  const state: IdleState = powerMonitor.getSystemIdleState(
    getIdleResetSeconds(),
  ) as IdleState;

  if (state === IdleState.Locked) {
    if (!lockStart) {
      lockStart = new Date();
      return false;
    } else {
      const lockSeconds = Number(
        ((+new Date() - +lockStart) / 1000).toFixed(0),
      );
      return lockSeconds > getIdleResetSeconds();
    }
  }

  lockStart = null;

  if (awayStart) {
    recordAwayBreak(awayStart);
    awayStart = null;
  }

  if (!settings.idleResetEnabled) {
    return false;
  }

  // Watching a video call or a video without touching anything isn't idle
  return state === IdleState.Idle && !isDisplaySleepPrevented();
}

export function isHavingBreak(): boolean {
  return havingBreak;
}

function checkShouldHaveBreak(): boolean {
  const settings: Settings = getSettings();
  const inWorkingHours = checkInWorkingHours();
  const idle = checkIdle();

  return !havingBreak && settings.breaksEnabled && inWorkingHours && !idle;
}

function checkBreak(): void {
  const now = moment();

  if (breakTime !== null && now > breakTime) {
    doBreak();
  }
}

export function startBreakNow(): void {
  startedFromTray = true;
  breakTime = moment();
  doBreak();
}

export function wasStartedFromTray(): boolean {
  return startedFromTray;
}

function tick(): void {
  try {
    const settings = getSettings();
    const now = moment();
    const inWorkingHours = checkInWorkingHoursAt(now, settings);
    const wasInWorkingHours = lastTick
      ? checkInWorkingHoursAt(moment(lastTick), settings)
      : inWorkingHours;

    if (!wasInWorkingHours && inWorkingHours) {
      resetTimeSinceLastBreak("Reset time since last break [working-hours]");
    }

    const shouldHaveBreak = checkShouldHaveBreak();

    // This can happen if the computer is put to sleep. In this case, we want
    // to skip the break if the time the computer was unresponsive was greater
    // than the idle reset.
    const secondsSinceLastTick = lastTick
      ? Math.abs(+new Date() - +lastTick) / 1000
      : 0;
    const breakSeconds = getBreakSeconds();
    const lockSeconds = lockStart && Math.abs(+new Date() - +lockStart) / 1000;

    if (secondsSinceLastTick > breakSeconds) {
      // The computer has been slept for longer than the break period. In this
      // case, it's not particularly helpful to show an idle reset
      // notification, so just reset the break
      lockStart = null;
      breakTime = null;
      // Recorded once the user is back, which may be after unlocking
      if (lastTick) {
        markAway(lastTick);
      }
      resetTimeSinceLastBreak("Break auto-detected via system suspension");
    } else if (
      lockStart &&
      lockSeconds !== null &&
      lockSeconds > breakSeconds
    ) {
      // The computer has been locked for longer than the break period. In this
      // case, it's not particularly helpful to show an idle reset
      // notification, so unset idle start
      markAway(idleStart ?? lockStart);
      idleStart = null;
      lockStart = null;
    } else if (secondsSinceLastTick > getIdleResetSeconds()) {
      //  If idleStart exists, it means we were idle before the computer slept.
      //  If it doesn't exist, count the computer going unresponsive as the
      //  start of the idle period.
      if (!idleStart) {
        lockStart = null;
        idleStart = lastTick;
      }
      scheduleNextBreak();
    }

    if (!shouldHaveBreak && !havingBreak && breakTime) {
      if (checkIdle()) {
        const idleResetSeconds = getIdleResetSeconds();
        // Calculate when idle actually started by subtracting idle duration
        idleStart = new Date(Date.now() - idleResetSeconds * 1000);
      }
      breakTime = null;
      buildTray();
      return;
    }

    if (shouldHaveBreak && !breakTime) {
      scheduleNextBreak();
      return;
    }

    if (shouldHaveBreak) {
      checkBreak();
    }
  } finally {
    lastTick = new Date();
  }
}

let tickInterval: NodeJS.Timeout;

export function initBreaks(systemIdleMonitor?: SystemIdleMonitor): void {
  powerMonitor = systemIdleMonitor ?? require("electron").powerMonitor;

  const settings: Settings = getSettings();

  if (settings.breaksEnabled) {
    scheduleNextBreak();
  }

  if (tickInterval) {
    clearInterval(tickInterval);
  }

  tickInterval = setInterval(tick, 1000);
}
