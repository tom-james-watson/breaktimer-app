import type { MenuItemConstructorOptions } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings, Settings } from "../../types/settings";

const harness = vi.hoisted(() => ({
  havingBreak: false,
  settings: {} as Settings,
  builtTemplate: [] as MenuItemConstructorOptions[],
  setContextMenu: vi.fn(),
  exit: vi.fn(),
  createSettingsWindow: vi.fn(),
  setSettings: vi.fn(),
}));

vi.mock("electron", () => {
  class MockTray {
    on = vi.fn();
    popUpContextMenu = vi.fn();
    setTitle = vi.fn();
    setContextMenu = harness.setContextMenu;
  }

  return {
    app: {
      getPath: () => "/tmp",
      getAppPath: () => "/tmp/app",
      exit: harness.exit,
    },
    dialog: { showMessageBox: vi.fn() },
    Menu: {
      buildFromTemplate: (template: MenuItemConstructorOptions[]) => {
        harness.builtTemplate = template;
        return template;
      },
    },
    Tray: MockTray,
  };
});

vi.mock("electron-log", () => ({ default: { info: vi.fn() } }));
vi.mock("./breaks", () => ({
  checkIdle: () => false,
  checkInWorkingHours: () => true,
  getBreakTime: () => null,
  getTimeSinceLastCompletedBreak: () => 0,
  isHavingBreak: () => harness.havingBreak,
  startBreakNow: vi.fn(),
}));
vi.mock("./store", () => ({
  getDisableEndTime: () => null,
  getSettings: () => harness.settings,
  setDisableEndTime: vi.fn(),
  setSettings: harness.setSettings,
}));
vi.mock("./windows", () => ({
  createSettingsWindow: harness.createSettingsWindow,
}));

describe("tray menu during breaks", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    harness.havingBreak = false;
    harness.builtTemplate = [];
    harness.settings = { ...defaultSettings };
  });

  it("enables Disable, Settings, and Quit when not having a break", async () => {
    const tray = await import("./tray.js");
    tray.buildTray();

    const disableItem = harness.builtTemplate.find(
      (item) => item.label === "Disable...",
    );
    const settingsItem = harness.builtTemplate.find(
      (item) => item.label === "Settings...",
    );
    const quitItem = harness.builtTemplate.find(
      (item) => item.label === "Quit",
    );

    expect(disableItem?.enabled).toBe(true);
    expect(settingsItem?.enabled).toBe(true);
    expect(quitItem?.enabled).toBe(true);
  });

  it("disables Disable, Settings, and Quit during an active break", async () => {
    harness.havingBreak = true;
    const tray = await import("./tray.js");
    tray.buildTray();

    const disableItem = harness.builtTemplate.find(
      (item) => item.label === "Disable...",
    );
    const settingsItem = harness.builtTemplate.find(
      (item) => item.label === "Settings...",
    );
    const quitItem = harness.builtTemplate.find(
      (item) => item.label === "Quit",
    );

    expect(disableItem?.enabled).toBe(false);
    expect(settingsItem?.enabled).toBe(false);
    expect(quitItem?.enabled).toBe(false);

    // Defense-in-depth: invoking handlers directly while having a break is a no-op
    vi.useFakeTimers();
    quitItem?.click?.({} as never, undefined, {} as never);
    vi.runAllTimers();
    vi.useRealTimers();
    settingsItem?.click?.({} as never, undefined, {} as never);
    if (Array.isArray(disableItem?.submenu)) {
      disableItem.submenu[0]?.click?.({} as never, undefined, {} as never);
    }

    expect(harness.exit).not.toHaveBeenCalled();
    expect(harness.createSettingsWindow).not.toHaveBeenCalled();
    expect(harness.setSettings).not.toHaveBeenCalled();
  });
});
