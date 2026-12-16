import { BrowserWindow, Notification, nativeImage, powerMonitor } from 'electron';
import fs from 'fs';
import { formatDateISO, getDayKeyForDate } from '../shared/grid';
import type { MissedReminderSummary, Reminder, ReminderNotificationEvent } from '../shared/types';
import type { YouDatabase } from './database';

export function parseTimeToMinutes(timeHHMM: string): number | null {
  const m = timeHHMM.trim().match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  if (!m) return null;
  return Number.parseInt(m[1], 10) * 60 + Number.parseInt(m[2], 10);
}

export interface EvaluatedDueReminders {
  onTime: Reminder[];
  missed: Reminder[];
}

export function evaluateDueReminders(
  enabledReminders: Reminder[],
  now: Date
): EvaluatedDueReminders {
  const todayISO = formatDateISO(now);
  const dayKey = getDayKeyForDate(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const onTime: Reminder[] = [];
  const missed: Reminder[] = [];

  for (const reminder of enabledReminders) {
    if (reminder.last_fired_date === todayISO) continue;
    if (!reminder.days.includes(dayKey)) continue;

    const targetMinutes = parseTimeToMinutes(reminder.time_hhmm);
    if (targetMinutes === null) continue;
    if (nowMinutes < targetMinutes) continue;

    // 0..1 minute tolerance = on-time; > 1 minute late = missed while asleep or app was closed
    if (nowMinutes - targetMinutes <= 1) {
      onTime.push(reminder);
    } else {
      missed.push(reminder);
    }
  }

  return { onTime, missed };
}

export class ReminderScheduler {
  private timer: NodeJS.Timeout | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private wakeListenerRegistered = false;
  private getDb: () => YouDatabase;
  private getWindow: () => BrowserWindow | null;
  private onFocusApp: () => void;
  private iconPath?: string;

  constructor(
    getDb: () => YouDatabase,
    getWindow: () => BrowserWindow | null,
    onFocusApp: () => void,
    iconPath?: string
  ) {
    this.getDb = getDb;
    this.getWindow = getWindow;
    this.onFocusApp = onFocusApp;
    this.iconPath = iconPath;
  }

  private onSystemWake = (): void => {
    // Give macOS/Windows/Linux 2.5s after sleep wake or screen unlock to restore notification daemon
    setTimeout(() => {
      this.checkDueReminders();
    }, 2_500);
  };

  public start(): void {
    this.stop();
    // Tick every 15 seconds so reminders fire within seconds of the target minute
    this.timer = setInterval(() => {
      this.checkDueReminders();
    }, 15_000);

    // Run an initial check shortly after startup to catch any reminders missed while closed
    this.startupTimer = setTimeout(() => {
      this.checkDueReminders();
    }, 4_000);

    // Catch up immediately whenever laptop wakes from sleep or screen unlocks
    if (!this.wakeListenerRegistered) {
      try {
        powerMonitor.on('resume', this.onSystemWake);
        powerMonitor.on('unlock-screen', this.onSystemWake);
        this.wakeListenerRegistered = true;
      } catch {
        // powerMonitor may be unavailable in headless test environments
      }
    }
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.wakeListenerRegistered) {
      try {
        powerMonitor.removeListener('resume', this.onSystemWake);
        powerMonitor.removeListener('unlock-screen', this.onSystemWake);
      } catch {
        // ignore
      }
      this.wakeListenerRegistered = false;
    }
  }

  private getNotificationIcon(): Electron.NativeImage | undefined {
    // On macOS Electron uses the app bundle icon automatically; Windows/Linux benefit from explicit icon
    if (process.platform === 'darwin' || !this.iconPath || !fs.existsSync(this.iconPath)) {
      return undefined;
    }
    try {
      return nativeImage.createFromPath(this.iconPath);
    } catch {
      return undefined;
    }
  }

  public checkDueReminders(now: Date = new Date()): void {
    try {
      const db = this.getDb();
      const settings = db.getSettings();
      if (!settings.notificationsEnabled) return;

      const todayISO = formatDateISO(now);
      const enabledReminders = db.listAllEnabledReminders();
      const { onTime, missed } = evaluateDueReminders(enabledReminders, now);

      for (const reminder of onTime) {
        this.fireReminder(reminder, todayISO, false);
      }

      if (missed.length > 0) {
        this.handleMissedReminders(missed, todayISO);
      }
    } catch (err) {
      console.error('[YOU] Reminder scheduler error:', err);
    }
  }

  private handleMissedReminders(missed: Reminder[], todayISO: string): void {
    const db = this.getDb();
    for (const r of missed) {
      db.markReminderFired(r.id, todayISO);
    }

    // Notify in-app UI so missed reminders are always surfaced clearly on wake/open
    const win = this.getWindow();
    const summaryPayload: MissedReminderSummary[] = missed.map((r) => ({
      id: r.id,
      cellId: r.cell_id,
      kind: r.kind,
      title: r.title,
      time_hhmm: r.time_hhmm,
      body:
        r.body ||
        (r.cell_text ? `Habit: ${r.cell_text}` : 'Time to check in on your Harada sheet.'),
    }));
    if (win && !win.isDestroyed()) {
      win.webContents.send('you:missed-reminders', summaryPayload);
    }

    if (!Notification.isSupported()) return;

    const icon = this.getNotificationIcon();
    if (missed.length === 1) {
      const r = missed[0];
      const bodyText =
        r.body ||
        (r.cell_text ? `Habit: ${r.cell_text}` : 'Time to check in on your Harada sheet.');
      const notif = new Notification({
        title: `YOU · Missed ${r.time_hhmm} Reminder`,
        body: `${r.title} — ${bodyText}`,
        silent: !r.sound,
        ...(icon ? { icon } : {}),
      });
      notif.on('click', () => {
        this.focusAndDispatchClick(r, bodyText);
      });
      notif.show();
      return;
    }

    // Multiple missed reminders while asleep/closed -> send one crisp digest instead of spamming
    const preview = missed
      .slice(0, 3)
      .map((r) => `${r.time_hhmm} ${r.title}`)
      .join(' · ');
    const extra = missed.length > 3 ? ` (+${missed.length - 3} more)` : '';
    const notif = new Notification({
      title: `YOU · ${missed.length} Missed Reminders Today`,
      body: `${preview}${extra}`,
      silent: !missed.some((r) => r.sound),
      ...(icon ? { icon } : {}),
    });
    notif.on('click', () => {
      this.focusAndDispatchClick(missed[0], `${preview}${extra}`);
    });
    notif.show();
  }

  private focusAndDispatchClick(reminder: Reminder, bodyText: string): void {
    this.onFocusApp();
    const win = this.getWindow();
    if (win && !win.isDestroyed()) {
      const payload: ReminderNotificationEvent = {
        reminderId: reminder.id,
        cellId: reminder.cell_id,
        kind: reminder.kind,
        title: reminder.title,
        body: bodyText,
      };
      win.webContents.send('you:notification-clicked', payload);
    }
  }

  private fireReminder(reminder: Reminder, todayISO: string, isMissed: boolean): void {
    const db = this.getDb();
    db.markReminderFired(reminder.id, todayISO);

    if (!Notification.isSupported()) return;

    const bodyText =
      reminder.body ||
      (reminder.cell_text ? `Habit: ${reminder.cell_text}` : 'Time to check in on your Harada sheet.');
    const icon = this.getNotificationIcon();

    const notif = new Notification({
      title: isMissed ? `YOU · Missed ${reminder.time_hhmm} Reminder` : `YOU · ${reminder.title}`,
      body: isMissed ? `${reminder.title} — ${bodyText}` : bodyText,
      silent: !reminder.sound,
      ...(icon ? { icon } : {}),
    });

    notif.on('click', () => {
      this.focusAndDispatchClick(reminder, bodyText);
    });

    notif.show();
  }

  public sendTest(title?: string, body?: string): { ok: boolean; error?: string } {
    if (!Notification.isSupported()) {
      return { ok: false, error: 'System notifications are not supported on this platform.' };
    }
    try {
      const icon = this.getNotificationIcon();
      const notif = new Notification({
        title: title || 'YOU · Arrange Your Life',
        body: body || 'Reminders are active! Your daily habits and micro-journal prompts will notify you right on time.',
        silent: false,
        ...(icon ? { icon } : {}),
      });
      notif.on('click', () => {
        this.onFocusApp();
      });
      notif.show();
      return { ok: true };
    } catch (err: unknown) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to dispatch notification.' };
    }
  }
}
