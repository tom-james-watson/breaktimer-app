import type { BrowserWindowConstructorOptions } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings, Settings } from "../../types/settings";

interface MockWindow {
  options: BrowserWindowConstructorOptions;
  listeners: Record<string, Array<(...args: unknown[]) => void>>;
  webContentsListeners: Record<string, Array<(...args: unknown[]) => void>>;
  setVisibleOnAllWorkspaces: ReturnType<typeof vi.fn>;
  setAlwaysOnTop: ReturnType<typeof vi.fn>;
  setFullScreenable: ReturnType<typeof vi.fn>;
  setClosable: ReturnType<typeof vi.fn>;
  setFocusable: ReturnType<typeof vi.fn>;
  setSize: ReturnType<typeof vi.fn>;
  setPosition: ReturnType<typeof vi.fn>;
  focus: ReturnType<typeof vi.fn>;
  moveTop: ReturnType<typeof vi.fn>;
  loadURL: ReturnType<typeof vi.fn>;
  showInactive: ReturnType<typeof vi.fn>;
  isDestroyed: ReturnType<typeof vi.fn>;
  close: () => void;
  getBounds: ReturnType<typeof vi.fn>;
}

const harness = vi.hoisted(() => ({
  windows: [] as MockWindow[],
  settings: {} as Settings,
  endPopupBreak: vi.fn(),
}));

vi.mock("electron", () => {
  class MockBrowserWindow {
    options: BrowserWindowConstructorOptions;
    listeners: Record<string, Array<(...args: unknown[]) => void>> = {};
    webContentsListeners: Record<string, Array<(...args: unknown[]) => void>> =
      {};
    setVisibleOnAllWorkspaces = vi.fn();
    setAlwaysOnTop = vi.fn();
    setFullScreenable = vi.fn();
    setClosable = vi.fn();
    setFocusable = vi.fn();
    setSize = vi.fn();
    setPosition = vi.fn();
    focus = vi.fn();
    moveTop = vi.fn();
    loadURL = vi.fn();
    showInactive = vi.fn();
    destroyed = false;
    isDestroyed = vi.fn(() => this.destroyed);
    getBounds = vi.fn(() => ({ x: 0, y: 0, width: 500, height: 80 }));
    webContents = {
      on: (event: string, cb: (...args: unknown[]) => void) => {
        this.webContentsListeners[event] ??= [];
        this.webContentsListeners[event].push(cb);
      },
      send: vi.fn(),
    };
    close = vi.fn(() => {
      if (this.destroyed) return;
      const event = {
        defaultPrevented: false,
        preventDefault: () => {
          event.defaultPrevented = true;
        },
      };
      for (const cb of this.listeners.close ?? []) {
        cb(event);
      }
      if (!event.defaultPrevented) {
        this.destroyed = true;
        for (const cb of this.listeners.closed ?? []) {
          cb();
        }
      }
    });

    on(event: string, cb: (...args: unknown[]) => void) {
      this.listeners[event] ??= [];
      this.listeners[event].push(cb);
    }

    constructor(options: BrowserWindowConstructorOptions) {
      this.options = options;
      harness.windows.push(this as unknown as MockWindow);
    }
  }

  return {
    app: { dock: { hide: vi.fn() }, hide: vi.fn() },
    BrowserWindow: MockBrowserWindow,
    screen: {
      getAllDisplays: () => [
        { bounds: { x: 0, y: 0, width: 1920, height: 1080 } },
      ],
      getDisplayNearestPoint: () => ({
        bounds: { x: 0, y: 0, width: 1920, height: 1080 },
      }),
    },
  };
});

vi.mock("electron-log", () => ({ default: { warn: vi.fn(), info: vi.fn() } }));
vi.mock("./breaks", () => ({ endPopupBreak: harness.endPopupBreak }));
vi.mock("./store", () => ({ getSettings: () => harness.settings }));

describe("break windows protection", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    harness.windows = [];
    harness.settings = { ...defaultSettings };
  });

  it("creates non-closable screen-saver-level break windows hidden from taskbar", async () => {
    const windows = await import("./windows.js");
    windows.createBreakWindows();

    expect(harness.windows).toHaveLength(1);
    const win = harness.windows[0];

    expect(win.options.skipTaskbar).toBe(true);
    expect(win.options.closable).toBe(false);
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(true, "screen-saver");
  });

  it("prevents closing break windows until explicitly allowed", async () => {
    const windows = await import("./windows.js");
    windows.createBreakWindows();

    const win = harness.windows[0];
    win.close();
    expect(harness.endPopupBreak).not.toHaveBeenCalled();

    windows.closeBreakWindows();
    expect(win.setClosable).toHaveBeenCalledWith(true);
    expect(harness.endPopupBreak).toHaveBeenCalledOnce();
  });

  it("blocks Alt+F4 and Escape on break windows", async () => {
    const windows = await import("./windows.js");
    windows.createBreakWindows();

    const win = harness.windows[0];
    const handler = win.webContentsListeners["before-input-event"][0];

    const altF4Event = { preventDefault: vi.fn() };
    handler(altF4Event, { alt: true, key: "F4", control: false, meta: false });
    expect(altF4Event.preventDefault).toHaveBeenCalledOnce();

    const escEvent = { preventDefault: vi.fn() };
    handler(escEvent, {
      alt: false,
      key: "Escape",
      control: false,
      meta: false,
    });
    expect(escEvent.preventDefault).toHaveBeenCalledOnce();
  });
});
