import { app, BrowserWindow, screen } from 'electron';
import path from 'path';
import type { WidgetId, WidgetInstanceState } from '../shared/types';
import { DEFAULT_WIDGETS, type YouDatabase } from './database';

const WIDGET_DEFAULTS_ORDER: WidgetId[] = [
  'goal-compass',
  'today-tasks',
  'mini-mandala',
  'streak-pulse',
  'next-reminders',
  'micro-journal',
];

export class WidgetManager {
  private windows = new Map<WidgetId, BrowserWindow>();
  private getDb: () => YouDatabase;
  private getMainWindow: () => BrowserWindow | null;
  private isDev: boolean;
  private devUrl?: string;
  private isShuttingDown = false;

  constructor(
    getDb: () => YouDatabase,
    getMainWindow: () => BrowserWindow | null,
    isDev: boolean,
    devUrl?: string
  ) {
    this.getDb = getDb;
    this.getMainWindow = getMainWindow;
    this.isDev = isDev;
    this.devUrl = devUrl;
  }

  public getStates(): Record<WidgetId, WidgetInstanceState> {
    const saved = this.getDb().getSettings().widgets || DEFAULT_WIDGETS;
    const out: Record<string, WidgetInstanceState> = {};
    for (const id of WIDGET_DEFAULTS_ORDER) {
      const base = { ...DEFAULT_WIDGETS[id], ...(saved[id] || {}), id };
      base.open = this.windows.has(id) && !this.windows.get(id)!.isDestroyed();
      out[id] = base;
    }
    return out as Record<WidgetId, WidgetInstanceState>;
  }

  private persistState(id: WidgetId, patch: Partial<WidgetInstanceState>): Record<WidgetId, WidgetInstanceState> {
    const db = this.getDb();
    const current = db.getSettings().widgets || DEFAULT_WIDGETS;
    const nextAll: Record<WidgetId, WidgetInstanceState> = {
      ...DEFAULT_WIDGETS,
      ...current,
      [id]: {
        ...DEFAULT_WIDGETS[id],
        ...(current[id] || {}),
        ...patch,
        id,
      },
    };
    db.updateSettings({ widgets: nextAll });
    this.broadcastWidgetStates();
    return nextAll;
  }

  public broadcastWorkspaceUpdated(): void {
    const main = this.getMainWindow();
    if (main && !main.isDestroyed()) {
      main.webContents.send('you:workspace-updated');
    }
    for (const win of this.windows.values()) {
      if (!win.isDestroyed()) {
        win.webContents.send('you:workspace-updated');
      }
    }
  }

  public broadcastWidgetStates(): void {
    const states = this.getStates();
    const main = this.getMainWindow();
    if (main && !main.isDestroyed()) {
      main.webContents.send('you:widgets-changed', states);
    }
    for (const win of this.windows.values()) {
      if (!win.isDestroyed()) {
        win.webContents.send('you:widgets-changed', states);
      }
    }
  }

  public restoreSavedWidgets(): void {
    const saved = this.getDb().getSettings().widgets || DEFAULT_WIDGETS;
    for (const id of WIDGET_DEFAULTS_ORDER) {
      if (saved[id]?.open) {
        this.openWidget(id);
      }
    }
  }

  public openWidget(id: WidgetId): WidgetInstanceState {
    const existing = this.windows.get(id);
    if (existing && !existing.isDestroyed()) {
      existing.show();
      existing.focus();
      return this.getStates()[id];
    }

    const saved = this.getDb().getSettings().widgets?.[id] || DEFAULT_WIDGETS[id];
    const width = saved.width || DEFAULT_WIDGETS[id].width || 320;
    const height = saved.height || DEFAULT_WIDGETS[id].height || 320;

    // Position neatly near top-right of primary workArea if no saved coords
    const workArea = screen.getPrimaryDisplay().workArea;
    const idx = WIDGET_DEFAULTS_ORDER.indexOf(id);
    const defaultX = Math.max(workArea.x + 24, workArea.x + workArea.width - width - 28 - (idx % 2) * 34);
    const defaultY = Math.min(
      workArea.y + workArea.height - height - 24,
      workArea.y + 28 + (idx % 3) * 44
    );

    const x = typeof saved.x === 'number' ? saved.x : defaultX;
    const y = typeof saved.y === 'number' ? saved.y : defaultY;
    const alwaysOnTop = saved.alwaysOnTop ?? DEFAULT_WIDGETS[id].alwaysOnTop;

    const win = new BrowserWindow({
      x,
      y,
      width,
      height,
      minWidth: 250,
      minHeight: 200,
      maxWidth: 640,
      maxHeight: 680,
      frame: false,
      transparent: true,
      hasShadow: true,
      resizable: true,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });

    if (process.platform === 'darwin' && alwaysOnTop) {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    }

    if (this.isDev && this.devUrl) {
      win.loadURL(`${this.devUrl}?widget=${encodeURIComponent(id)}`);
    } else {
      win.loadFile(path.join(__dirname, '../../dist/index.html'), {
        query: { widget: id },
      });
    }

    win.once('ready-to-show', () => {
      win.showInactive();
    });

    let saveBoundsTimer: NodeJS.Timeout | null = null;
    const scheduleSaveBounds = () => {
      if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
      saveBoundsTimer = setTimeout(() => {
        if (win.isDestroyed()) return;
        const b = win.getBounds();
        this.persistState(id, { x: b.x, y: b.y, width: b.width, height: b.height, open: true });
      }, 350);
    };

    win.on('move', scheduleSaveBounds);
    win.on('resize', scheduleSaveBounds);

    win.on('closed', () => {
      if (saveBoundsTimer) clearTimeout(saveBoundsTimer);
      this.windows.delete(id);
      if (!this.isShuttingDown) {
        this.persistState(id, { open: false });
      }
    });

    this.windows.set(id, win);
    this.persistState(id, { open: true, x, y, width, height, alwaysOnTop });
    return this.getStates()[id];
  }

  public closeWidget(id: WidgetId): void {
    const win = this.windows.get(id);
    this.persistState(id, { open: false });
    if (win && !win.isDestroyed()) {
      win.close();
    }
    this.windows.delete(id);
    this.broadcastWidgetStates();
  }

  public closeAllWidgets(): void {
    for (const id of Array.from(this.windows.keys())) {
      this.closeWidget(id);
    }
  }

  public setAlwaysOnTop(id: WidgetId, alwaysOnTop: boolean): WidgetInstanceState {
    const win = this.windows.get(id);
    if (win && !win.isDestroyed()) {
      win.setAlwaysOnTop(alwaysOnTop, 'floating');
      if (process.platform === 'darwin') {
        win.setVisibleOnAllWorkspaces(alwaysOnTop, { visibleOnFullScreen: alwaysOnTop });
      }
    }
    this.persistState(id, { alwaysOnTop });
    return this.getStates()[id];
  }

  public destroyAllForQuit(): void {
    this.isShuttingDown = true;
    for (const win of this.windows.values()) {
      if (!win.isDestroyed()) {
        win.destroy();
      }
    }
    this.windows.clear();
  }
}
