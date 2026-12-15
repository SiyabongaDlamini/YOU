import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Flame,
  Plus,
  Star,
} from 'lucide-react';
import { formatDateISO, shiftDateISO } from '../../shared/grid';
import type { CellWithStats, Chart, JournalEntry } from '../../shared/types';

interface TodayViewProps {
  chart: Chart;
  cells: CellWithStats[];
  selectedDate: string;
  onChangeDate: (dateISO: string) => void;
  onToggleHabit: (cellId: number, dateISO: string) => Promise<void>;
  onUpdateHabitNotes: (cellId: number, dateISO: string, notes: string) => Promise<void>;
  onToggleFocus: (cellId: number, nextFocus: number) => Promise<void>;
  onNotifyToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const MOODS = [
  { id: 'focused', label: 'Focused' },
  { id: 'steady', label: 'Steady' },
  { id: 'stretched', label: 'Stretched' },
  { id: 'grateful', label: 'Grateful' },
];

export const TodayView: React.FC<TodayViewProps> = ({
  chart,
  cells,
  selectedDate,
  onChangeDate,
  onToggleHabit,
  onUpdateHabitNotes,
  onToggleFocus,
  onNotifyToast,
}) => {
  const [showAllActions, setShowAllActions] = useState(false);
  const [cursorIndex, setCursorIndex] = useState(0);
  const [expandedNoteCellId, setExpandedNoteCellId] = useState<number | null>(null);
  const [habitNoteDraft, setHabitNoteDraft] = useState('');

  // Micro-journal state
  const [win, setWin] = useState('');
  const [bottleneck, setBottleneck] = useState('');
  const [tomorrowPriority, setTomorrowPriority] = useState('');
  const [mood, setMood] = useState('steady');
  const [journalSavedAt, setJournalSavedAt] = useState<string | null>(null);
  const [recentEntries, setRecentEntries] = useState<JournalEntry[]>([]);

  const todayISO = formatDateISO();

  const visibleHabits = useMemo(() => {
    const actions = cells.filter((c) => c.type === 'action' && c.text.trim().length > 0);
    if (showAllActions) return actions;
    const focused = actions.filter((c) => c.is_active_focus === 1);
    return focused;
  }, [cells, showAllActions]);

  const completedCount = visibleHabits.filter((h) => h.completed_today).length;
  const pct = visibleHabits.length > 0 ? Math.round((completedCount / visibleHabits.length) * 100) : 0;

  // Load journal entry for selectedDate
  useEffect(() => {
    let active = true;
    window.you.getJournalEntry(chart.id, selectedDate).then((entry) => {
      if (!active) return;
      setWin(entry?.win ?? '');
      setBottleneck(entry?.bottleneck ?? '');
      setTomorrowPriority(entry?.tomorrow_priority ?? '');
      setMood(entry?.mood ?? 'steady');
      setJournalSavedAt(entry?.updated_at ?? null);
    });
    window.you.listJournalEntries(chart.id, 10).then((list) => {
      if (active) setRecentEntries(list);
    });
    return () => {
      active = false;
    };
  }, [chart.id, selectedDate]);

  // Clamp keyboard cursor
  useEffect(() => {
    if (cursorIndex >= visibleHabits.length) {
      setCursorIndex(Math.max(0, visibleHabits.length - 1));
    }
  }, [visibleHabits.length, cursorIndex]);

  // J / K / Space keyboard execution loop!
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
      if (visibleHabits.length === 0) return;

      if (e.key === 'j' || e.key === 'ArrowDown') {
        e.preventDefault();
        setCursorIndex((i) => Math.min(visibleHabits.length - 1, i + 1));
      } else if (e.key === 'k' || e.key === 'ArrowUp') {
        e.preventDefault();
        setCursorIndex((i) => Math.max(0, i - 1));
      } else if (e.key === ' ') {
        e.preventDefault();
        const habit = visibleHabits[cursorIndex];
        if (habit) onToggleHabit(habit.id, selectedDate);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visibleHabits, cursorIndex, selectedDate, onToggleHabit]);

  const persistJournal = async (nextMood = mood) => {
    const saved = await window.you.saveJournalEntry(chart.id, selectedDate, {
      win,
      bottleneck,
      tomorrow_priority: tomorrowPriority,
      mood: nextMood,
    });
    setJournalSavedAt(saved.updated_at);
    const list = await window.you.listJournalEntries(chart.id, 10);
    setRecentEntries(list);
  };

  const formattedDateHeading = useMemo(() => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  }, [selectedDate]);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {/* Top bar */}
      <header
        className="titlebar-drag flex shrink-0 items-center justify-between border-b px-6 py-3"
        style={{ backgroundColor: 'var(--sidebar-bg)', borderColor: 'var(--rule-hairline)' }}
      >
        <div className="titlebar-no-drag flex items-center gap-3">
          <div className="flex items-center rounded-md border" style={{ borderColor: 'var(--rule-hairline)', backgroundColor: 'var(--paper-bg)' }}>
            <button
              onClick={() => onChangeDate(shiftDateISO(selectedDate, -1))}
              className="px-2 py-1.5 transition hover:opacity-75"
              style={{ color: 'var(--ink-secondary)' }}
              title="Previous Day"
            >
              <ChevronLeft size={14} />
            </button>
            <span className="flex items-center gap-1.5 px-2.5 font-mono text-xs font-medium" style={{ color: 'var(--ink)' }}>
              <Calendar size={12} style={{ color: 'var(--accent)' }} />
              {selectedDate}
            </span>
            <button
              onClick={() => onChangeDate(shiftDateISO(selectedDate, 1))}
              disabled={selectedDate >= todayISO}
              className="px-2 py-1.5 transition hover:opacity-75 disabled:opacity-30"
              style={{ color: 'var(--ink-secondary)' }}
              title="Next Day"
            >
              <ChevronRight size={14} />
            </button>
          </div>

          {selectedDate !== todayISO && (
            <button
              onClick={() => onChangeDate(todayISO)}
              className="rounded-md border px-2.5 py-1.5 text-xs font-medium"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--accent)',
                color: 'var(--accent)',
              }}
            >
              Jump to Today
            </button>
          )}
        </div>

        <div className="titlebar-no-drag flex items-center gap-2">
          <button
            onClick={() => setShowAllActions((v) => !v)}
            className="rounded-md border px-3 py-1.5 text-xs font-medium transition"
            style={{
              backgroundColor: showAllActions ? 'var(--accent-soft)' : 'var(--paper-bg)',
              borderColor: showAllActions ? 'var(--accent)' : 'var(--rule-hairline)',
              color: showAllActions ? 'var(--accent)' : 'var(--ink)',
            }}
          >
            {showAllActions ? 'Showing All Habits' : 'Focused Habits Only'}
          </button>
        </div>
      </header>

      {/* Main Desk Surface */}
      <div className="flex-1 overflow-auto p-6 md:p-8">
        <div className="mx-auto grid max-w-[1040px] grid-cols-1 gap-6 lg:grid-cols-12">
          {/* LEFT: Routine Check Sheet (7 cols) */}
          <section className="paper-sheet rounded-[4px] p-6 lg:col-span-7">
            <div className="mb-5 flex items-end justify-between border-b pb-4" style={{ borderColor: 'var(--rule-hairline)' }}>
              <div>
                <p
                  className="text-[10px] font-semibold uppercase tracking-[0.16em]"
                  style={{ color: 'var(--accent)' }}
                >
                  Harada Routine Check Sheet
                </p>
                <h2 className="mt-1 font-serif text-2xl font-semibold" style={{ color: 'var(--ink)' }}>
                  {formattedDateHeading}
                </h2>
              </div>
              <div className="text-right">
                <div className="font-serif text-2xl font-bold" style={{ color: 'var(--accent)' }}>
                  {pct}%
                </div>
                <div className="font-mono text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  {completedCount}/{visibleHabits.length} stamped
                </div>
              </div>
            </div>

            {/* Thin ink progress bar */}
            <div
              className="mb-5 h-1.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--paper-muted)' }}
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${pct}%`, backgroundColor: 'var(--done-ink)' }}
              />
            </div>

            {visibleHabits.length === 0 ? (
              <div
                className="rounded-md border border-dashed p-8 text-center"
                style={{ borderColor: 'var(--rule-hairline)' }}
              >
                <p className="font-serif text-base" style={{ color: 'var(--ink)' }}>
                  No focused daily habits pinned yet.
                </p>
                <p className="mt-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
                  Pin 3 to 5 high-leverage actions on your 9×9 sheet—or browse all 64 habits below.
                </p>
                <button
                  onClick={() => setShowAllActions(true)}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                >
                  <Plus size={13} />
                  Show All Habits to Pin
                </button>
              </div>
            ) : (
              <div className="divide-y" style={{ borderColor: 'var(--rule-hairline)' }}>
                {visibleHabits.map((habit, idx) => {
                  const isFocusedRow = idx === cursorIndex;
                  const isNoteOpen = expandedNoteCellId === habit.id;
                  return (
                    <div
                      key={habit.id}
                      onClick={() => setCursorIndex(idx)}
                      className="group py-3 transition"
                      style={{
                        borderColor: 'var(--rule-hairline)',
                        backgroundColor: isFocusedRow ? 'var(--paper-muted)' : 'transparent',
                        marginLeft: -12,
                        marginRight: -12,
                        paddingLeft: 12,
                        paddingRight: 12,
                        borderRadius: 4,
                      }}
                    >
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleHabit(habit.id, selectedDate);
                          }}
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                            habit.completed_today ? 'animate-ink-stamp' : ''
                          }`}
                          style={{
                            borderColor: habit.completed_today ? 'var(--done-ink)' : 'var(--ink-muted)',
                            backgroundColor: habit.completed_today ? 'var(--done-ink)' : 'var(--paper-elevated)',
                            color: '#fff',
                          }}
                        >
                          {habit.completed_today && <Check size={12} strokeWidth={3} />}
                        </button>

                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-[14px] font-medium leading-snug ${
                              habit.completed_today ? 'line-through opacity-65' : ''
                            }`}
                            style={{ color: 'var(--ink)' }}
                          >
                            {habit.text}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                            <span
                              className="rounded px-1.5 py-0.5 text-[10px] font-medium"
                              style={{ backgroundColor: 'var(--paper-bg)', color: 'var(--ink-secondary)' }}
                            >
                              {habit.pillar_name}
                            </span>
                            {habit.current_streak > 0 && (
                              <span className="flex items-center gap-0.5 font-mono" style={{ color: 'var(--accent)' }}>
                                <Flame size={11} />
                                {habit.current_streak}d
                              </span>
                            )}
                            {habit.is_decaying && (
                              <span className="flex items-center gap-0.5" style={{ color: 'var(--decay-ink)' }}>
                                <AlertTriangle size={11} />
                                Needs attention
                              </span>
                            )}
                            {habit.today_notes && (
                              <span className="truncate italic">“{habit.today_notes}”</span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isNoteOpen) {
                                setExpandedNoteCellId(null);
                              } else {
                                setExpandedNoteCellId(habit.id);
                                setHabitNoteDraft(habit.today_notes || '');
                              }
                            }}
                            className="rounded px-2 py-1 text-[11px] opacity-60 transition hover:opacity-100"
                            style={{ color: 'var(--ink-secondary)' }}
                          >
                            Note
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleFocus(habit.id, habit.is_active_focus === 1 ? 0 : 1);
                            }}
                            title={habit.is_active_focus === 1 ? 'Unpin from Focus' : 'Pin to Focus'}
                            className="rounded p-1 transition hover:opacity-100"
                            style={{
                              color: habit.is_active_focus === 1 ? 'var(--accent)' : 'var(--ink-muted)',
                            }}
                          >
                            <Star size={14} fill={habit.is_active_focus === 1 ? 'currentColor' : 'none'} />
                          </button>
                        </div>
                      </div>

                      {isNoteOpen && (
                        <div className="mt-2.5 pl-8">
                          <input
                            autoFocus
                            value={habitNoteDraft}
                            onChange={(e) => setHabitNoteDraft(e.target.value)}
                            onBlur={async () => {
                              await onUpdateHabitNotes(habit.id, selectedDate, habitNoteDraft);
                              setExpandedNoteCellId(null);
                            }}
                            onKeyDown={async (e) => {
                              if (e.key === 'Enter') {
                                await onUpdateHabitNotes(habit.id, selectedDate, habitNoteDraft);
                                setExpandedNoteCellId(null);
                              }
                              if (e.key === 'Escape') setExpandedNoteCellId(null);
                            }}
                            placeholder="Add a quick note for today's check-in…"
                            className="w-full rounded border px-2.5 py-1.5 text-xs outline-none"
                            style={{
                              backgroundColor: 'var(--paper-bg)',
                              borderColor: 'var(--rule-hairline)',
                              color: 'var(--ink)',
                            }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="mt-5 border-t pt-3 font-mono text-[10px]" style={{ borderColor: 'var(--rule-hairline)', color: 'var(--ink-muted)' }}>
              Keyboard: J / K to move · Space to ink-stamp complete
            </div>
          </section>

          {/* RIGHT: 3-Line Micro-Journal (5 cols) */}
          <section className="flex flex-col gap-5 lg:col-span-5">
            <div className="paper-sheet rounded-[4px] p-6">
              <div className="mb-4 flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--rule-hairline)' }}>
                <div>
                  <p
                    className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em]"
                    style={{ color: 'var(--accent)' }}
                  >
                    <BookOpen size={12} />
                    3-Line Micro-Journal
                  </p>
                  <h3 className="mt-0.5 font-serif text-lg font-semibold" style={{ color: 'var(--ink)' }}>
                    Daily Reflection
                  </h3>
                </div>
                {journalSavedAt && (
                  <span className="font-mono text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                    Saved
                  </span>
                )}
              </div>

              {/* Mood Seals */}
              <div className="mb-4 flex flex-wrap gap-1.5">
                {MOODS.map((m) => {
                  const active = mood === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setMood(m.id);
                        persistJournal(m.id);
                      }}
                      className="rounded-full border px-2.5 py-1 text-[11px] font-medium transition"
                      style={{
                        backgroundColor: active ? 'var(--accent)' : 'var(--paper-muted)',
                        borderColor: active ? 'var(--accent)' : 'var(--rule-hairline)',
                        color: active ? 'var(--accent-text)' : 'var(--ink-secondary)',
                      }}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-4">
                <div>
                  <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-secondary)' }}>
                    1. One Win Today
                  </label>
                  <textarea
                    value={win}
                    onChange={(e) => setWin(e.target.value)}
                    onBlur={() => persistJournal()}
                    rows={2}
                    placeholder="What moved the needle today?"
                    className="ruled-paper-input w-full resize-none bg-transparent font-serif text-sm outline-none"
                    style={{ color: 'var(--ink)' }}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-secondary)' }}>
                    2. One Bottleneck
                  </label>
                  <textarea
                    value={bottleneck}
                    onChange={(e) => setBottleneck(e.target.value)}
                    onBlur={() => persistJournal()}
                    rows={2}
                    placeholder="Where did friction or distraction creep in?"
                    className="ruled-paper-input w-full resize-none bg-transparent font-serif text-sm outline-none"
                    style={{ color: 'var(--ink)' }}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-secondary)' }}>
                    3. Tomorrow’s #1 Priority
                  </label>
                  <textarea
                    value={tomorrowPriority}
                    onChange={(e) => setTomorrowPriority(e.target.value)}
                    onBlur={() => persistJournal()}
                    rows={2}
                    placeholder="If only one thing gets done tomorrow…"
                    className="ruled-paper-input w-full resize-none bg-transparent font-serif text-sm outline-none"
                    style={{ color: 'var(--ink)' }}
                  />
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    await persistJournal();
                    onNotifyToast(`Saved reflection for ${selectedDate}.`, 'success');
                  }}
                  className="w-full rounded-md py-2 text-xs font-semibold transition hover:opacity-90"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                >
                  Save Reflection to .mmb
                </button>
              </div>
            </div>

            {/* Recent Journal Index */}
            {recentEntries.length > 0 && (
              <div className="paper-sheet rounded-[4px] p-5">
                <h4 className="mb-3 text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: 'var(--ink-muted)' }}>
                  Recent Entries
                </h4>
                <div className="space-y-2">
                  {recentEntries.slice(0, 5).map((entry) => (
                    <button
                      key={entry.id}
                      onClick={() => onChangeDate(entry.date)}
                      className="flex w-full items-start justify-between gap-2 rounded border px-3 py-2 text-left text-xs transition hover:opacity-85"
                      style={{
                        backgroundColor: entry.date === selectedDate ? 'var(--accent-soft)' : 'var(--paper-muted)',
                        borderColor: entry.date === selectedDate ? 'var(--accent)' : 'var(--rule-hairline)',
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-mono text-[11px] font-semibold" style={{ color: 'var(--ink)' }}>
                          {entry.date}
                        </div>
                        <div className="mt-0.5 truncate font-serif text-xs" style={{ color: 'var(--ink-secondary)' }}>
                          {entry.win || entry.tomorrow_priority || entry.bottleneck || '(Empty entry)'}
                        </div>
                      </div>
                      <span className="text-[10px] capitalize" style={{ color: 'var(--ink-muted)' }}>
                        {entry.mood}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
