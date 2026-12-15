import { BrowserWindow, Notification } from 'electron';
import { formatDateISO, getDayKeyForDate } from '../shared/grid';
import type { Reminder, ReminderNotificationEvent } from '../shared/types';
import type { YouDatabase } from './database';

export class ReminderScheduler {
  private timer: NodeJS.Timeout | null = null;
  private getDb: () => YouDatabase;
  private getWindow: () => BrowserWindow | null;
  private onFocusApp: () => void;

  constructor(
    getDb: () => YouDatabase,
    getWindow: () => BrowserWindow | null,
    onFocusApp: () => void
  ) {
    this.getDb = getDb;
    this.getWindow = getWindow;
    this.onFocusApp = onFocusApp;
  }

  public start(): void {
    this.stop();
    // Tick every 15 seconds so reminders fire within seconds of the target minute
    this.timer = setInterval(() => {
      this.checkDueReminders();
    }, 15_000);
    // Also run an initial check shortly after startup
    setTimeout(() => this.checkDueReminders(), 4_000);
  }

  public stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public checkDueReminders(): void {
    try {
      const db = this.getDb();
      const settings = db.getSettings();
      if (!settings.notificationsEnabled) return;
      if (!Notification.isSupported()) return;

      const now = new Date();
      const todayISO = formatDateISO(now);
      const dayKey = getDayKeyForDate(now);
      const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

      const enabledReminders = db.listAllEnabledReminders();
      for (const reminder of enabledReminders) {
        if (reminder.last_fired_date === todayISO) continue;
        if (!reminder.days.includes(dayKey)) continue;
        if (reminder.time_hhmm !== currentHHMM) continue;

        this.fireReminder(reminder, todayISO);
      }
    } catch (err) {
      console.error('[YOU] Reminder scheduler error:', err);
    }
  }

  private fireReminder(reminder: Reminder, todayISO: string): void {
    const db = this.getDb();
    db.markReminderFired(reminder.id, todayISO);

    const bodyText =
      reminder.body ||
      (reminder.cell_text ? `Habit: ${reminder.cell_text}` : 'Time to check in on your Harada sheet.');

    const notif = new Notification({
      title: `YOU · ${reminder.title}`,
      body: bodyText,
      silent: !reminder.sound,
    });

    notif.on('click', () => {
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
    });

    notif.show();
  }

  public sendTest(title?: string, body?: string): { ok: boolean; error?: string } {
    if (!Notification.isSupported()) {
      return { ok: false, error: 'System notifications are not supported on this platform.' };
    }
    try {
      const notif = new Notification({
        title: title || 'YOU · Arrange Your Life',
        body: body || 'Reminders are active! Your daily habits and micro-journal prompts will notify you right on time.',
        silent: false,
      });
      notif.on('click', () => {
        this.onFocusApp();
      });
      notif.show();
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Failed to dispatch notification.' };
    }
  }
}
