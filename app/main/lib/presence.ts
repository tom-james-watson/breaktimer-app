import { execFile } from "child_process";

const CHECK_INTERVAL_MS = 15 * 1000;

let displaySleepPrevented = false;
let presenceInterval: NodeJS.Timeout;

// Reads the system-wide count from `pmset -g assertions`
export function parseDisplaySleepPrevented(output: string): boolean {
  const match = output.match(/^\s*PreventUserIdleDisplaySleep\s+(\d+)/m);
  return match !== null && Number(match[1]) > 0;
}

function check(): void {
  execFile("/usr/bin/pmset", ["-g", "assertions"], (error, stdout) => {
    displaySleepPrevented = !error && parseDisplaySleepPrevented(stdout);
  });
}

// Whether an app is keeping the display awake, which apps such as Zoom, Meet
// and video players do while the user watches without typing or moving the
// mouse. Always false on platforms other than macOS.
export function isDisplaySleepPrevented(): boolean {
  return displaySleepPrevented;
}

export function initPresence(): void {
  if (process.platform !== "darwin") {
    return;
  }

  if (presenceInterval) {
    clearInterval(presenceInterval);
  }

  check();
  presenceInterval = setInterval(check, CHECK_INTERVAL_MS);
}
