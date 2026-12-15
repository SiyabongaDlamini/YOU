import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  Check,
  Compass,
  ExternalLink,
  Flame,
  Grid3X3,
  Pin,
  PinOff,
  X,
} from 'lucide-react';
import { formatDateISO, getDayKeyForDate } from '../../shared/grid';
import type {
  AppSettings,
  ChartBundle,
  HeatmapDay,
  Reminder,
  WidgetId,
  WidgetInstanceState,
} from '../../shared/types';
import { applyThemeToDocument, getThemeById } from '../themes';
import { getReadableInkForHex, isCustomHexColor } from '../utils/cellColors';
import { Heatmap } from './Heatmap';

interface DesktopWidgetShellProps {
  widgetId: WidgetId;
}

const WIDGET_META: Record<WidgetId, { title: string; tab: string }> = {
  'goal-compass': { title: 'Goal Compass', tab: 'grid' },
  'today-tasks': { title: 'Today’s Focus', tab: 'today' },
  'mini-mandala': { title: 'Mini 9×9 Sheet', tab: 'grid' },
  'streak-pulse': { title: 'Streak Pulse', tab: 'insights' },
  'next-reminders': { title: 'Reminders', tab: 'reminders' },
  'micro-journal': { title: 'Desk Micro-Journal', tab: 'today' },
};

function computeCountdown(timeHHMM: string, days: string[]): string {
  const now = new Date();
  const todayKey = getDayKeyForDate(now);
  const [h, m] = timeHHMM.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return timeHHMM;
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const targetMins = h * 60 + m;

  if (days.includes(todayKey) && targetMins >= nowMins) {
    const diff = targetMins - nowMins;
    if (diff === 0) return 'Now';
    if (diff < 60) return `in ${diff}m`;
    return `in ${Math.floor(diff / 60)}h ${diff % 60}m`;
  }
  return `Next ${timeHHMM}`;
}

export const DesktopWidgetShell: React.FC<DesktopWidgetShellProps> = ({ widgetId }) => {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [widgetState, setWidgetState] = useState<WidgetInstanceState | null>(null);
  const [bundle, setBundle] = useState<ChartBundle | null>(null);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [heatmap, setHeatmap] = useState<HeatmapDay[]>([]);
  const [winText, setWinText] = useState('');
  const [bottleneckText, setBottleneckText] = useState('');
  const [priorityText, setPriorityText] = useState('');
  const [journalSaved, setJournalSaved] = useState(false);
  const [, setClockTick] = useState(0);

  useEffect(() => {
    document.documentElement.dataset.widget = 'true';
    const interval = setInterval(() => setClockTick((t) => t + 1), 30_000);
    return () => {
      clearInterval(interval);
      delete document.documentElement.dataset.widget;
    };
  }, []);

  const loadAll = useCallback(async () => {
    const [loadedSettings, charts, states] = await Promise.all([
      window.you.getSettings(),
      window.you.listCharts(),
      window.you.listWidgetStates(),
    ]);
    setSettings(loadedSettings);
    setWidgetState(states[widgetId]);

    const theme = getThemeById(loadedSettings.theme);
    applyThemeToDocument(theme, loadedSettings.paperGrain);

    const chartId =
      loadedSettings.activeChartId && charts.some((c) => c.id === loadedSettings.activeChartId)
        ? loadedSettings.activeChartId
        : charts[0]?.id;

    if (!chartId) return;
    const today = formatDateISO();

    const [nextBundle, nextReminders] = await Promise.all([
      window.you.getChartBundle(chartId, today),
      window.you.listReminders(chartId),
    ]);
    setBundle(nextBundle);
    setReminders(nextReminders);

    if (widgetId === 'streak-pulse') {
      const hm = await window.you.getChartHeatmap(chartId, 98);
      setHeatmap(hm);
    }

    if (widgetId === 'micro-journal') {
      const entry = await window.you.getJournalEntry(chartId, today);
      setWinText(entry?.win ?? '');
      setBottleneckText(entry?.bottleneck ?? '');
      setPriorityText(entry?.tomorrow_priority ?? '');
    }
  }, [widgetId]);

  useEffect(() => {
    loadAll();
    const offUpdate = window.you.onWorkspaceUpdated(() => {
      loadAll();
    });
    const offStates = window.you.onWidgetStatesChanged((states) => {
      if (states[widgetId]) setWidgetState(states[widgetId]);
    });
    return () => {
      offUpdate();
      offStates();
    };
  }, [loadAll, widgetId]);

  const theme = useMemo(
    () => getThemeById(settings?.theme ?? 'washi-cream'),
    [settings?.theme]
  );

  const cellMap = useMemo(() => {
    const m = new Map<string, ChartBundle['cells'][0]>();
    if (bundle) {
      for (const c of bundle.cells) m.set(`${c.grid_x},${c.grid_y}`, c);
    }
    return m;
  }, [bundle]);

  const meta = WIDGET_META[widgetId];
  const alwaysOnTop = widgetState?.alwaysOnTop ?? false;

  const handleTogglePin = async () => {
    const updated = await window.you.setWidgetAlwaysOnTop(widgetId, !alwaysOnTop);
    setWidgetState(updated);
  };

  const handleSaveJournal = async () => {
    if (!bundle) return;
    const today = formatDateISO();
    const existing = await window.you.getJournalEntry(bundle.chart.id, today);
    await window.you.saveJournalEntry(bundle.chart.id, today, {
      win: winText,
      bottleneck: bottleneckText,
      tomorrow_priority: priorityText,
      mood: existing?.mood ?? 'steady',
    });
    setJournalSaved(true);
    setTimeout(() => setJournalSaved(false), 1800);
  };

  const renderBody = () => {
    if (!bundle) {
      return (
        <div className="flex flex-1 items-center justify-center p-4 text-xs" style={{ color: 'var(--ink-muted)' }}>
          Loading YOU…
        </div>
      );
    }

    // 1. GOAL COMPASS (3x3 Main Goal + 8 Pillars)
    if (widgetId === 'goal-compass') {
      return (
        <div className="flex flex-1 flex-col p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="truncate font-serif text-xs font-semibold" style={{ color: 'var(--ink-secondary)' }}>
              {bundle.chart.title}
            </span>
            <span className="font-mono text-[10px]" style={{ color: 'var(--ink-muted)' }}>
              {bundle.chart.year}
            </span>
          </div>
          <div
            className="grid flex-1 grid-cols-3 grid-rows-3 border"
            style={{ borderColor: 'var(--rule-strong)', backgroundColor: 'var(--rule-hairline)', gap: 1 }}
          >
            {[3, 4, 5].map((gy) =>
              [3, 4, 5].map((gx) => {
                const cell = cellMap.get(`${gx},${gy}`);
                const isCore = gx === 4 && gy === 4;
                const customHex = isCustomHexColor(cell?.color_tag) ? cell!.color_tag : null;
                const tint =
                  theme.pillarTints && cell && cell.pillar_index >= 0
                    ? theme.pillarTints[cell.pillar_index]
                    : null;
                const bg = customHex
                  ? customHex
                  : isCore
                  ? 'var(--core-bg)'
                  : tint
                  ? tint.headerBg
                  : 'var(--pillar-bg)';
                const color = customHex
                  ? getReadableInkForHex(customHex)
                  : isCore && !theme.pillarTints
                  ? 'var(--accent)'
                  : 'var(--ink)';
                return (
                  <button
                    key={`${gx}-${gy}`}
                    onClick={() => window.you.focusMainWindow('grid', cell?.id)}
                    className="flex items-center justify-center p-1.5 text-center transition hover:opacity-85"
                    style={{ backgroundColor: bg, color }}
                    title="Click to jump into YOU"
                  >
                    <span className="line-clamp-3 font-serif text-[11px] font-bold leading-tight">
                      {cell?.text?.trim() || (isCore ? 'Main Goal' : '·')}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      );
    }

    // 2. TODAY'S FOCUS TASKS (Interactive Desktop Checklist)
    if (widgetId === 'today-tasks') {
      const focused = bundle.cells.filter(
        (c) => c.type === 'action' && c.is_active_focus === 1 && c.text.trim().length > 0
      );
      const done = focused.filter((c) => c.completed_today).length;
      const pct = focused.length > 0 ? Math.round((done / focused.length) * 100) : 0;

      return (
        <div className="flex flex-1 flex-col overflow-hidden p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-mono text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              {formatDateISO()}
            </span>
            <span className="font-serif text-sm font-bold" style={{ color: 'var(--accent)' }}>
              {done}/{focused.length} stamped
            </span>
          </div>
          <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--paper-muted)' }}>
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${pct}%`, backgroundColor: 'var(--done-ink)' }}
            />
          </div>
          {focused.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center p-3">
              <p className="font-serif text-xs" style={{ color: 'var(--ink-secondary)' }}>
                No daily focus habits pinned yet.
              </p>
              <button
                onClick={() => window.you.focusMainWindow('grid')}
                className="mt-2 rounded px-2.5 py-1 text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                Pin Habits in YOU
              </button>
            </div>
          ) : (
            <div className="flex-1 space-y-1.5 overflow-y-auto pr-0.5">
              {focused.map((h) => (
                <button
                  key={h.id}
                  onClick={() => window.you.toggleHabitLog(h.id, formatDateISO())}
                  className="flex w-full items-start gap-2.5 rounded-md border px-2.5 py-2 text-left transition hover:opacity-90"
                  style={{
                    backgroundColor: h.completed_today ? 'var(--done-bg)' : 'var(--paper-elevated)',
                    borderColor: h.completed_today ? 'var(--done-ink)' : 'var(--rule-hairline)',
                  }}
                >
                  <span
                    className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                      h.completed_today ? 'animate-ink-stamp' : ''
                    }`}
                    style={{
                      borderColor: h.completed_today ? 'var(--done-ink)' : 'var(--ink-muted)',
                      backgroundColor: h.completed_today ? 'var(--done-ink)' : 'transparent',
                      color: '#fff',
                    }}
                  >
                    {h.completed_today && <Check size={10} strokeWidth={3} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-xs font-medium leading-snug ${h.completed_today ? 'line-through opacity-65' : ''}`}
                      style={{ color: 'var(--ink)' }}
                    >
                      {h.text}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                      <span>{h.pillar_name}</span>
                      {h.current_streak > 0 && (
                        <span className="flex items-center gap-0.5 font-mono" style={{ color: 'var(--accent)' }}>
                          <Flame size={9} /> {h.current_streak}d
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    // 3. MINI 9x9 MANDALA GLANCE
    if (widgetId === 'mini-mandala') {
      return (
        <div className="flex flex-1 flex-col p-2.5">
          <div
            className="grid flex-1 grid-cols-3 border"
            style={{ borderColor: 'var(--rule-strong)', backgroundColor: 'var(--rule-strong)', gap: 1.5 }}
          >
            {[0, 1, 2].map((by) =>
              [0, 1, 2].map((bx) => (
                <div
                  key={`${bx}-${by}`}
                  className="grid grid-cols-3 grid-rows-3"
                  style={{ backgroundColor: 'var(--rule-hairline)', gap: 1 }}
                >
                  {[0, 1, 2].map((ly) =>
                    [0, 1, 2].map((lx) => {
                      const gx = bx * 3 + lx;
                      const gy = by * 3 + ly;
                      const cell = cellMap.get(`${gx},${gy}`);
                      const customHex = isCustomHexColor(cell?.color_tag) ? cell!.color_tag : null;
                      const tint =
                        theme.pillarTints && cell && cell.pillar_index >= 0
                          ? theme.pillarTints[cell.pillar_index]
                          : null;
                      let bg = 'var(--paper-bg)';
                      if (customHex) bg = customHex;
                      else if (cell?.type === 'core') bg = 'var(--core-bg)';
                      else if (cell?.type === 'pillar_center' || cell?.type === 'pillar_outer')
                        bg = tint ? tint.headerBg : 'var(--pillar-bg)';
                      else if (cell?.completed_today) bg = 'var(--done-bg)';
                      else if (tint) bg = tint.cellBg;

                      const color = customHex
                        ? getReadableInkForHex(customHex)
                        : (cell?.type === 'core' || cell?.type === 'pillar_outer') && !theme.pillarTints
                        ? 'var(--accent)'
                        : 'var(--ink)';

                      return (
                        <button
                          key={`${gx}-${gy}`}
                          onClick={() => window.you.focusMainWindow('grid', cell?.id)}
                          title={cell?.text || `Cell (${gx + 1},${gy + 1})`}
                          className="relative flex items-center justify-center overflow-hidden p-0.5 text-center transition hover:opacity-80"
                          style={{ backgroundColor: bg, color }}
                        >
                          {cell?.is_active_focus === 1 && (
                            <span
                              className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: 'var(--accent)' }}
                            />
                          )}
                          <span className="line-clamp-2 text-[7px] leading-tight font-medium">
                            {cell?.text?.trim() || ''}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      );
    }

    // 4. STREAK PULSE & 14-WEEK HEATMAP
    if (widgetId === 'streak-pulse') {
      const actions = bundle.cells.filter((c) => c.type === 'action');
      const totalStamps = actions.reduce((acc, c) => acc + c.total_completions, 0);
      const bestStreak = actions.reduce((acc, c) => Math.max(acc, c.best_streak), 0);
      const decaying = actions.filter((c) => c.is_decaying).length;
      const top = [...actions]
        .filter((c) => c.text.trim() && c.current_streak > 0)
        .sort((a, b) => b.current_streak - a.current_streak)
        .slice(0, 2);

      return (
        <div className="flex flex-1 flex-col justify-between p-3.5 overflow-hidden">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded border p-2 text-center" style={{ backgroundColor: 'var(--paper-elevated)', borderColor: 'var(--rule-hairline)' }}>
              <div className="font-serif text-base font-bold" style={{ color: 'var(--accent)' }}>{totalStamps}</div>
              <div className="text-[9px] uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>Stamps</div>
            </div>
            <div className="rounded border p-2 text-center" style={{ backgroundColor: 'var(--paper-elevated)', borderColor: 'var(--rule-hairline)' }}>
              <div className="font-serif text-base font-bold" style={{ color: 'var(--ink)' }}>{bestStreak}d</div>
              <div className="text-[9px] uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>Best</div>
            </div>
            <div className="rounded border p-2 text-center" style={{ backgroundColor: 'var(--paper-elevated)', borderColor: 'var(--rule-hairline)' }}>
              <div className="font-serif text-base font-bold" style={{ color: decaying > 0 ? 'var(--decay-ink)' : 'var(--done-ink)' }}>
                {decaying}
              </div>
              <div className="text-[9px] uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>Blind Spots</div>
            </div>
          </div>

          <div className="my-2">
            <Heatmap data={heatmap} days={98} maxLevel={4} compact />
          </div>

          {top.length > 0 && (
            <div className="space-y-1">
              {top.map((c) => (
                <div key={c.id} className="flex items-center justify-between text-[11px]">
                  <span className="truncate" style={{ color: 'var(--ink-secondary)' }}>{c.text}</span>
                  <span className="ml-2 flex items-center gap-0.5 font-mono font-bold" style={{ color: 'var(--accent)' }}>
                    <Flame size={10} /> {c.current_streak}d
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    // 5. NEXT REMINDERS & LIVE COUNTDOWN
    if (widgetId === 'next-reminders') {
      return (
        <div className="flex flex-1 flex-col overflow-hidden p-3.5">
          {reminders.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center text-center">
              <Bell size={20} className="mb-1.5 opacity-40" style={{ color: 'var(--ink-muted)' }} />
              <p className="font-serif text-xs" style={{ color: 'var(--ink-secondary)' }}>
                No reminders scheduled yet.
              </p>
              <button
                onClick={() => window.you.focusMainWindow('reminders')}
                className="mt-2 rounded px-2.5 py-1 text-[11px] font-semibold"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                Schedule Reminders
              </button>
            </div>
          ) : (
            <div className="flex-1 space-y-2 overflow-y-auto pr-0.5">
              {reminders.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-2"
                  style={{
                    backgroundColor: r.enabled ? 'var(--paper-elevated)' : 'var(--paper-muted)',
                    borderColor: 'var(--rule-hairline)',
                    opacity: r.enabled ? 1 : 0.6,
                  }}
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold" style={{ color: 'var(--ink)' }}>
                      {r.title}
                    </div>
                    <div className="font-mono text-[10px]" style={{ color: 'var(--accent)' }}>
                      {r.time_hhmm} · {r.enabled ? computeCountdown(r.time_hhmm, r.days) : 'Paused'}
                    </div>
                  </div>
                  <button
                    onClick={() => window.you.updateReminder(r.id, { enabled: !r.enabled })}
                    className="shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold"
                    style={{
                      backgroundColor: r.enabled ? 'var(--done-bg)' : 'var(--paper-bg)',
                      borderColor: r.enabled ? 'var(--done-ink)' : 'var(--rule-hairline)',
                      color: r.enabled ? 'var(--done-ink)' : 'var(--ink-muted)',
                    }}
                  >
                    {r.enabled ? 'On' : 'Off'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      );
    }

    // 6. QUICK 3-LINE MICRO-JOURNAL STICKY NOTE
    return (
      <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto p-3.5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10px]" style={{ color: 'var(--ink-muted)' }}>
            {formatDateISO()}
          </span>
          {journalSaved && (
            <span className="font-mono text-[10px] font-semibold" style={{ color: 'var(--done-ink)' }}>
              Saved to .mmb
            </span>
          )}
        </div>

        <div>
          <label className="block text-[9px] font-semibold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
            1. One Win Today
          </label>
          <input
            value={winText}
            onChange={(e) => setWinText(e.target.value)}
            onBlur={handleSaveJournal}
            placeholder="What went well?"
            className="w-full border-b bg-transparent py-1 font-serif text-xs outline-none"
            style={{ borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
          />
        </div>

        <div>
          <label className="block text-[9px] font-semibold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
            2. One Bottleneck
          </label>
          <input
            value={bottleneckText}
            onChange={(e) => setBottleneckText(e.target.value)}
            onBlur={handleSaveJournal}
            placeholder="What caused friction?"
            className="w-full border-b bg-transparent py-1 font-serif text-xs outline-none"
            style={{ borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
          />
        </div>

        <div>
          <label className="block text-[9px] font-semibold uppercase tracking-wider" style={{ color: 'var(--accent)' }}>
            3. Tomorrow’s #1 Priority
          </label>
          <input
            value={priorityText}
            onChange={(e) => setPriorityText(e.target.value)}
            onBlur={handleSaveJournal}
            placeholder="One thing that matters most…"
            className="w-full border-b bg-transparent py-1 font-serif text-xs outline-none"
            style={{ borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
          />
        </div>

        <button
          onClick={handleSaveJournal}
          className="mt-auto rounded py-1.5 text-[11px] font-semibold transition hover:opacity-90"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
        >
          Save Note
        </button>
      </div>
    );
  };

  return (
    <div className="h-screen w-screen p-1.5 select-none">
      <div
        className="paper-sheet flex h-full w-full flex-col overflow-hidden rounded-xl border"
        style={{
          backgroundColor: 'var(--paper-bg)',
          borderColor: 'var(--rule-strong)',
        }}
      >
        {/* Draggable Paper Widget Header */}
        <header
          className="titlebar-drag flex shrink-0 items-center justify-between border-b px-3 py-2"
          style={{ backgroundColor: 'var(--sidebar-bg)', borderColor: 'var(--rule-hairline)' }}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: 'var(--accent)' }} />
            <span className="truncate font-serif text-xs font-bold tracking-wide" style={{ color: 'var(--ink)' }}>
              YOU · {meta.title}
            </span>
          </div>

          <div className="titlebar-no-drag flex items-center gap-1">
            <button
              onClick={handleTogglePin}
              title={alwaysOnTop ? 'Pinned on top (click to unpin)' : 'Pin always on top'}
              className="rounded p-1 transition hover:opacity-80"
              style={{ color: alwaysOnTop ? 'var(--accent)' : 'var(--ink-muted)' }}
            >
              {alwaysOnTop ? <Pin size={12} /> : <PinOff size={12} />}
            </button>
            <button
              onClick={() => window.you.focusMainWindow(meta.tab)}
              title="Open main YOU app"
              className="rounded p-1 transition hover:opacity-80"
              style={{ color: 'var(--ink-muted)' }}
            >
              <ExternalLink size={12} />
            </button>
            <button
              onClick={() => window.you.closeWidget(widgetId)}
              title="Close widget"
              className="rounded p-1 transition hover:opacity-80"
              style={{ color: 'var(--ink-muted)' }}
            >
              <X size={13} />
            </button>
          </div>
        </header>

        {renderBody()}
      </div>
    </div>
  );
};
