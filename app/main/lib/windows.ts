import { app, BrowserWindow, screen } from "electron";
import log from "electron-log";
import path from "path";
import { endPopupBreak } from "./breaks";
import { getSettings } from "./store";

let settingsWindow: BrowserWindow | null = null;
let soundsWindow: BrowserWindow | null = null;
let breakWindows: BrowserWindow[] = [];
let allowBreakWindowsClose = false;

const getBrowserWindowUrl = (
  page: "settings" | "sounds" | "break",
  windowId?: number,
): string => {
  const windowParam = windowId !== undefined ? `&windowId=${windowId}` : "";
  if (process.env.NODE_ENV === "development") {
    return `http://localhost:1212/?page=${page}${windowParam}`;
  } else {
    return `file://${path.join(
      __dirname,
      "../../../dist/renderer/index.html",
    )}?page=${page}${windowParam}`;
  }
};

export function getWindows(): BrowserWindow[] {
  const windows = [];
  if (settingsWindow !== null) {
    windows.push(settingsWindow);
  }
  if (soundsWindow !== null) {
    windows.push(soundsWindow);
  }
  windows.push(...breakWindows);
  return windows;
}

export function createSettingsWindow(): void {
  if (settingsWindow) {
    settingsWindow.show();
    return;
  }

  settingsWindow = new BrowserWindow({
    title: "BreakTimer — Settings",
    show: false,
    width: 580,
    minWidth: 580,
    height: 625 + (process.platform === "win32" ? 40 : 0),
    minHeight: 625 + (process.platform === "win32" ? 40 : 0),
    autoHideMenuBar: true,
    icon:
      process.env.NODE_ENV === "development"
        ? path.join(__dirname, "../../../resources/tray/icon.png")
        : path.join(process.resourcesPath, "app/resources/tray/icon.png"),
    webPreferences: {
      devTools: true,
      preload: path.join(__dirname, "../../renderer/preload.js"),
    },
  });

  settingsWindow.loadURL(getBrowserWindowUrl("settings"));

  // Force enable devtools keyboard shortcuts
  settingsWindow.webContents.on("before-input-event", (event, input) => {
    if (
      input.key === "F12" ||
      (input.control && input.shift && input.key === "I")
    ) {
      settingsWindow?.webContents.toggleDevTools();
    }
  });

  settingsWindow.on("ready-to-show", () => {
    if (!settingsWindow) {
      throw new Error('"settingsWindow" is not defined');
    }
    settingsWindow.show();
    settingsWindow.focus();
  });

  settingsWindow.on("closed", () => {
    settingsWindow = null;
  });
}

export function createSoundsWindow(): void {
  soundsWindow = new BrowserWindow({
    show: false,
    skipTaskbar: true,
    webPreferences: {
      devTools: false,
      preload: path.join(__dirname, "../../renderer/preload.js"),
    },
  });

  soundsWindow.loadURL(getBrowserWindowUrl("sounds"));
}

export function createBreakWindows(): void {
  allowBreakWindowsClose = false;
  const settings = getSettings();

  let buttonCount = 1;
  if (settings.postponeBreakEnabled) buttonCount++;
  if (settings.skipBreakEnabled) buttonCount++;

  const notificationWidth =
    450 + (buttonCount - 1) * 50 + (buttonCount === 3 ? 20 : 0);

  const displays = screen.getAllDisplays();
  for (let windowIndex = 0; windowIndex < displays.length; windowIndex++) {
    const display = displays[windowIndex];
    const notificationHeight = 80;
    const breakWindow = new BrowserWindow({
      show: false,
      autoHideMenuBar: true,
      frame: false,
      x: display.bounds.x + display.bounds.width / 2 - notificationWidth / 2,
      y: display.bounds.y + 50,
      width: notificationWidth,
      height: notificationHeight,
      resizable: false,
      focusable: false,
      skipTaskbar: true,
      closable: false,
      transparent: true,
      hasShadow: false,
      webPreferences: {
        devTools: true,
        preload: path.join(__dirname, "../../renderer/preload.js"),
      },
    });

    breakWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    breakWindow.setAlwaysOnTop(true, "screen-saver");
    breakWindow.setFullScreenable(false);
    breakWindow.moveTop();

    if (process.platform === "darwin") {
      // setVisibleOnAllWorkspaces seems to have a bug that causes the dock to
      // unhide when called.
      app.dock?.hide();
    }

    breakWindow.loadURL(getBrowserWindowUrl("break", windowIndex));

    breakWindow.webContents.on("before-input-event", (event, input) => {
      const key = input.key.toLowerCase();
      if (
        (input.alt && key === "f4") ||
        ((input.meta || input.control) && (key === "q" || key === "w")) ||
        input.key === "Escape"
      ) {
        event.preventDefault();
      }
    });

    breakWindow.on("blur", () => {
      if (!breakWindow.isDestroyed() && !allowBreakWindowsClose) {
        breakWindow.setAlwaysOnTop(true, "screen-saver");
        breakWindow.moveTop();
      }
    });

    breakWindow.on("close", (event) => {
      if (!allowBreakWindowsClose) {
        event.preventDefault();
      }
    });

    breakWindow.on("ready-to-show", () => {
      if (!breakWindow) {
        throw new Error('"breakWindow" is not defined');
      }

      // Show as inactive to avoid stealing focus
      breakWindow.showInactive();
    });

    breakWindow.on("closed", () => {
      if (process.platform === "darwin") {
        // Ensure that focus is returned to the previous app when break windows
        // close.
        app.hide();
      }

      allowBreakWindowsClose = true;
      for (const win of breakWindows) {
        if (!win.isDestroyed()) {
          try {
            win.setClosable(true);
            win.close();
          } catch (err) {
            log.warn(err);
          }
        }
      }
      breakWindows = [];
      endPopupBreak();
    });

    breakWindows.push(breakWindow);
  }
}

export function allowCloseBreakWindows(): void {
  allowBreakWindowsClose = true;
  for (const win of breakWindows) {
    if (!win.isDestroyed()) {
      win.setClosable(true);
    }
  }
}

export function resizeBreakWindow(window: BrowserWindow): void {
  const display = screen.getDisplayNearestPoint(window.getBounds());
  const settings = getSettings();

  if (settings.showBackdrop) {
    // Fullscreen for backdrop mode
    window.setSize(display.bounds.width, display.bounds.height);
    window.setPosition(display.bounds.x, display.bounds.y);
    window.setAlwaysOnTop(true, "screen-saver");
    window.setFocusable(true);
    window.moveTop();
    if (breakWindows[0] === window) {
      window.focus();
    }
  } else {
    // Centered window for no backdrop mode
    const windowWidth = 500;
    const windowHeight = 300;
    const centerX =
      display.bounds.x + display.bounds.width / 2 - windowWidth / 2;
    const centerY =
      display.bounds.y + display.bounds.height / 2 - windowHeight / 2;

    window.setSize(windowWidth, windowHeight);
    window.setPosition(centerX, centerY);
    window.setAlwaysOnTop(true, "screen-saver");
  }
}

export function closeBreakWindows(): void {
  const firstWin = breakWindows[0];
  if (!firstWin) return;

  allowCloseBreakWindows();

  // The window's `.close` cleanup function will do everything else we need
  firstWin.close();
}
