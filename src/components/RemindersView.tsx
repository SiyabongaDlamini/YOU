import React, { useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  Clock,
  Plus,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ALL_DAYS } from '../../shared/grid';
import type { AppSettings, CellWithStats, Chart, DayKey, Reminder } from '../../shared/types';
import { NOTIFICATION_CENTER_NAME, TRAY_NAME } from '../utils/platform';

interface RemindersViewProps {
  chart: Chart;
  cells: CellWithStats[];
  reminders: Reminder[];
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onRefreshReminders: () => Promise<void>;
  onNotifyToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const DAY_LABELS: Record<DayKey, string> = {
  mon: 'M',
  tue: 'T',
  wed: 'W',
  thu: 'T',
  fri: 'F',
  sat: 'S',
  sun: 'S',
};

export const RemindersView: React.FC<RemindersViewProps> = ({
  chart,
  cells,
  reminders,
  settings,
  onUpdateSettings,
  onRefreshReminders,
  onNotifyToast,
}) => {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [timeHHMM, setTimeHHMM] = useState('08:30');
  const [selectedDays, setSelectedDays] = useState<DayKey[]>([...ALL_DAYS]);
  const [linkedCellId, setLinkedCellId] = useState<string>('');
  const [sound, setSound] = useState(true);
  const [kind, setKind] = useState<Reminder['kind']>('habit');
  const [creating, setCreating] = useState(false);

  const actionCells = useMemo(
    () => cells.filter((c) => c.type === 'action' && c.text.trim().length > 0),
    [cells]
  );

  const toggleDay = (d: DayKey) => {
    setSelectedDays((prev) =>
      prev.includes(d) ? (prev.length > 1 ? prev.filter((x) => x !== d) : prev) : [...prev, d]
    );
  };

  const handleTestNotification = async () => {
    const res = await window.you.sendTestNotification();
    if (res.ok) {
      onNotifyToast(`Test notification sent! Check your ${NOTIFICATION_CENTER_NAME}.`, 'success');
    } else {
      onNotifyToast(res.error || 'Could not send notification.', 'error');
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosenCell = linkedCellId ? actionCells.find((c) => String(c.id) === linkedCellId) : null;
    const finalTitle = title.trim() || (chosenCell ? chosenCell.text : 'Daily Check-In');
    const finalBody =
      body.trim() ||
      (chosenCell
        ? `Pillar: ${chosenCell.pillar_name} — Keep your streak alive.`
        : 'Open YOU to review your Harada sheet.');

    setCreating(true);
    try {
      await window.you.createReminder({
        chart_id: chart.id,
        cell_id: chosenCell ? chosenCell.id : null,
        title: finalTitle,
        body: finalBody,
        time_hhmm: timeHHMM,
        days: selectedDays,
        enabled: true,
        sound,
        kind: chosenCell ? 'habit' : kind,
      });
      setTitle('');
      setBody('');
      setLinkedCellId('');
      await onRefreshReminders();
      onNotifyToast(`Reminder scheduled for ${timeHHMM}.`, 'success');
    } finally {
      setCreating(false);
    }
  };

  const handleQuickPreset = async (preset: {
    title: string;
    body: string;
    time: string;
    kind: Reminder['kind'];
  }) => {
    await window.you.createReminder({
      chart_id: chart.id,
      cell_id: null,
      title: preset.title,
      body: preset.body,
      time_hhmm: preset.time,
      days: [...ALL_DAYS],
      enabled: true,
      sound: true,
      kind: preset.kind,
    });
    await onRefreshReminders();
    onNotifyToast(`Added "${preset.title}" at ${preset.time}.`, 'success');
  };

  const handleToggleEnabled = async (r: Reminder) => {
    await window.you.updateReminder(r.id, { enabled: !r.enabled });
    await onRefreshReminders();
  };

  const handleToggleSound = async (r: Reminder) => {
    await window.you.updateReminder(r.id, { sound: !r.sound });
    await onRefreshReminders();
  };

  const handleDelete = async (id: number) => {
    await window.you.deleteReminder(id);
    await onRefreshReminders();
    onNotifyToast('Reminder removed.', 'info');
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {/* Header */}
      <header
        className="titlebar-drag flex shrink-0 items-center justify-between border-b px-6 py-3"
        style={{ backgroundColor: 'var(--sidebar-bg)', borderColor: 'var(--rule-hairline)' }}
      >
        <div className="titlebar-no-drag flex items-center gap-2.5">
          <BellRing size={15} style={{ color: 'var(--accent)' }} />
          <span className="font-serif text-base font-semibold" style={{ color: 'var(--ink)' }}>
            Reminders & Desktop Notifications
          </span>
        </div>
        <div className="titlebar-no-drag flex items-center gap-2">
          <button
            onClick={handleTestNotification}
            className="flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition hover:opacity-85"
            style={{
              backgroundColor: 'var(--paper-bg)',
              borderColor: 'var(--rule-hairline)',
              color: 'var(--ink)',
            }}
          >
            <Bell size={13} style={{ color: 'var(--accent)' }} />
            Send Test Notification
          </button>
          <button
            onClick={() => onUpdateSettings({ notificationsEnabled: !settings.notificationsEnabled })}
            className="flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition"
            style={{
              backgroundColor: settings.notificationsEnabled ? 'var(--done-bg)' : 'var(--paper-muted)',
              borderColor: settings.notificationsEnabled ? 'var(--done-ink)' : 'var(--rule-hairline)',
              color: settings.notificationsEnabled ? 'var(--done-ink)' : 'var(--ink-muted)',
            }}
          >
            {settings.notificationsEnabled ? <Bell size={13} /> : <BellOff size={13} />}
            {settings.notificationsEnabled ? 'Notifications Active' : 'Notifications Paused'}
          </button>
        </div>
      </header>

      <div className="flex-1 overflow-auto p-6 md:p-8">
        <div className="mx-auto grid max-w-[1040px] grid-cols-1 gap-6 lg:grid-cols-12">
          {/* LEFT: Scheduled Reminders List (7 cols) */}
          <section className="paper-sheet rounded-[4px] p-6 lg:col-span-7">
            <div className="mb-4 flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--rule-hairline)' }}>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em]" style={{ color: 'var(--accent)' }}>
                  Active Schedule
                </p>
                <h2 className="mt-0.5 font-serif text-xl font-semibold" style={{ color: 'var(--ink)' }}>
                  Your Daily Nudges ({reminders.length})
                </h2>
              </div>
              <span className="font-mono text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                Runs in menu bar
              </span>
            </div>

            {reminders.length === 0 ? (
              <div
                className="rounded-md border border-dashed p-8 text-center"
                style={{ borderColor: 'var(--rule-hairline)' }}
              >
                <p className="font-serif text-base" style={{ color: 'var(--ink)' }}>
                  No reminders scheduled yet.
                </p>
                <p className="mt-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
                  Create a habit nudge on the right or pick a quick preset below.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {reminders.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-start justify-between gap-4 rounded-md border p-4 transition"
                    style={{
                      backgroundColor: r.enabled ? 'var(--paper-elevated)' : 'var(--paper-muted)',
                      borderColor: 'var(--rule-hairline)',
                      opacity: r.enabled ? 1 : 0.65,
                    }}
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <div
                        className="rounded border px-2.5 py-1.5 text-center font-mono text-base font-bold"
                        style={{
                          backgroundColor: 'var(--paper-bg)',
                          borderColor: 'var(--rule-hairline)',
                          color: r.enabled ? 'var(--accent)' : 'var(--ink-muted)',
                        }}
                      >
                        {r.time_hhmm}
                      </div>
                      <div className="min-w-0">
                        <div className="font-serif text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
                          {r.title}
                        </div>
                        {r.body && (
                          <div className="mt-0.5 text-xs" style={{ color: 'var(--ink-secondary)' }}>
                            {r.body}
                          </div>
                        )}
                        <div className="mt-2 flex flex-wrap items-center gap-1">
                          {ALL_DAYS.map((day) => {
                            const on = r.days.includes(day);
                            return (
                              <span
                                key={day}
                                className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold"
                                style={{
                                  backgroundColor: on ? 'var(--accent-soft)' : 'transparent',
                                  color: on ? 'var(--accent)' : 'var(--ink-muted)',
                                  border: `1px solid ${on ? 'var(--accent)' : 'var(--rule-hairline)'}`,
                                }}
                              >
                                {DAY_LABELS[day]}
                              </span>
                            );
                          })}
                          {r.cell_text && (
                            <span
                              className="ml-1.5 rounded px-1.5 py-0.5 text-[10px]"
                              style={{ backgroundColor: 'var(--paper-muted)', color: 'var(--ink-secondary)' }}
                            >
                              Habit: {r.cell_text}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        onClick={() => handleToggleSound(r)}
                        title={r.sound ? 'Sound ON' : 'Silent notification'}
                        className="rounded p-1.5 transition hover:opacity-80"
                        style={{ color: 'var(--ink-muted)' }}
                      >
                        {r.sound ? <Volume2 size={14} /> : <VolumeX size={14} />}
                      </button>
                      <button
                        onClick={() => handleToggleEnabled(r)}
                        className="rounded-full px-2.5 py-1 text-[11px] font-semibold transition"
                        style={{
                          backgroundColor: r.enabled ? 'var(--done-bg)' : 'var(--paper-bg)',
                          color: r.enabled ? 'var(--done-ink)' : 'var(--ink-muted)',
                          border: `1px solid ${r.enabled ? 'var(--done-ink)' : 'var(--rule-hairline)'}`,
                        }}
                      >
                        {r.enabled ? 'On' : 'Paused'}
                      </button>
                      <button
                        onClick={() => handleDelete(r.id)}
                        title="Delete reminder"
                        className="rounded p-1.5 transition hover:opacity-80"
                        style={{ color: 'var(--ink-muted)' }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* One-Click Routine Presets */}
            <div className="mt-6 border-t pt-4" style={{ borderColor: 'var(--rule-hairline)' }}>
              <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                Quick Harada Presets
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {[
                  {
                    title: 'Morning Check Sheet',
                    body: 'Review your 3–5 focused habits for today.',
                    time: '07:30',
                    kind: 'morning_sheet' as const,
                  },
                  {
                    title: 'Midday Alignment',
                    body: 'Are you protecting your top pillar today?',
                    time: '13:00',
                    kind: 'custom' as const,
                  },
                  {
                    title: 'Evening 3-Line Journal',
                    body: 'Log one win, one bottleneck, and tomorrow’s priority.',
                    time: '21:15',
                    kind: 'evening_journal' as const,
                  },
                ].map((preset) => (
                  <button
                    key={preset.title}
                    onClick={() => handleQuickPreset(preset)}
                    className="flex flex-col items-start rounded-md border p-3 text-left transition hover:opacity-85"
                    style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}
                  >
                    <span className="font-mono text-xs font-bold" style={{ color: 'var(--accent)' }}>
                      {preset.time}
                    </span>
                    <span className="mt-0.5 text-xs font-semibold" style={{ color: 'var(--ink)' }}>
                      + {preset.title}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* RIGHT: Create New Reminder (5 cols) */}
          <section className="paper-sheet h-fit rounded-[4px] p-6 lg:col-span-5">
            <div className="mb-4 border-b pb-3" style={{ borderColor: 'var(--rule-hairline)' }}>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em]" style={{ color: 'var(--accent)' }}>
                Schedule Notification
              </p>
              <h3 className="mt-0.5 font-serif text-lg font-semibold" style={{ color: 'var(--ink)' }}>
                New Reminder
              </h3>
            </div>

            <form onSubmit={handleCreate} className="space-y-4">
              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  Link to a Habit (Optional)
                </label>
                <select
                  value={linkedCellId}
                  onChange={(e) => {
                    setLinkedCellId(e.target.value);
                    const found = actionCells.find((c) => String(c.id) === e.target.value);
                    if (found && !title.trim()) {
                      setTitle(found.text);
                    }
                  }}
                  className="w-full rounded-md border px-3 py-2 text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--paper-bg)',
                    borderColor: 'var(--rule-hairline)',
                    color: 'var(--ink)',
                  }}
                >
                  <option value="">General Routine / Custom Reminder</option>
                  {actionCells.map((c) => (
                    <option key={c.id} value={c.id}>
                      [{c.pillar_name}] {c.text}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  Title
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Leave phone outside bedroom"
                  className="w-full rounded-md border px-3 py-2 text-sm outline-none"
                  style={{
                    backgroundColor: 'var(--paper-bg)',
                    borderColor: 'var(--rule-hairline)',
                    color: 'var(--ink)',
                  }}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  Message
                </label>
                <input
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Short encouraging cue when it pops up…"
                  className="w-full rounded-md border px-3 py-2 text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--paper-bg)',
                    borderColor: 'var(--rule-hairline)',
                    color: 'var(--ink)',
                  }}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                    Time
                  </label>
                  <div className="relative">
                    <Clock
                      size={13}
                      className="pointer-events-none absolute left-2.5 top-2.5"
                      style={{ color: 'var(--ink-muted)' }}
                    />
                    <input
                      type="time"
                      required
                      value={timeHHMM}
                      onChange={(e) => setTimeHHMM(e.target.value)}
                      className="w-full rounded-md border py-1.5 pl-8 pr-2 font-mono text-sm outline-none"
                      style={{
                        backgroundColor: 'var(--paper-bg)',
                        borderColor: 'var(--rule-hairline)',
                        color: 'var(--ink)',
                      }}
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                    Category
                  </label>
                  <select
                    value={kind}
                    onChange={(e) => setKind(e.target.value as Reminder['kind'])}
                    className="w-full rounded-md border px-2.5 py-2 text-xs outline-none"
                    style={{
                      backgroundColor: 'var(--paper-bg)',
                      borderColor: 'var(--rule-hairline)',
                      color: 'var(--ink)',
                    }}
                  >
                    <option value="habit">Habit Nudge</option>
                    <option value="morning_sheet">Morning Sheet</option>
                    <option value="evening_journal">Evening Journal</option>
                    <option value="custom">Custom</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  Repeat Days
                </label>
                <div className="flex items-center justify-between gap-1">
                  {ALL_DAYS.map((day) => {
                    const active = selectedDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleDay(day)}
                        className="flex h-8 w-8 items-center justify-center rounded-full border text-xs font-semibold transition"
                        style={{
                          backgroundColor: active ? 'var(--accent)' : 'var(--paper-bg)',
                          borderColor: active ? 'var(--accent)' : 'var(--rule-hairline)',
                          color: active ? 'var(--accent-text)' : 'var(--ink-secondary)',
                        }}
                      >
                        {DAY_LABELS[day]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-md border px-3 py-2 text-xs" style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}>
                <span style={{ color: 'var(--ink-secondary)' }}>Play notification sound</span>
                <input
                  type="checkbox"
                  checked={sound}
                  onChange={(e) => setSound(e.target.checked)}
                  className="accent-current"
                />
              </label>

              <button
                type="submit"
                disabled={creating}
                className="flex w-full items-center justify-center gap-1.5 rounded-md py-2.5 text-xs font-semibold transition hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                <Plus size={14} />
                {creating ? 'Scheduling…' : 'Add Reminder'}
              </button>
            </form>

            <p className="mt-4 text-[11px] leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
              Tip: Closing the YOU window keeps it resting quietly in your {TRAY_NAME} so reminders fire on time — and any reminder missed while your computer was asleep catches up automatically when you wake up.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
};
