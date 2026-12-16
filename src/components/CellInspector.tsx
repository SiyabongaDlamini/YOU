import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  Flame,
  Maximize2,
  Palette,
  RotateCcw,
  Star,
  X,
} from 'lucide-react';
import { ALL_DAYS, formatDateISO } from '../../shared/grid';
import type { CellWithStats, HeatmapDay, Reminder } from '../../shared/types';
import { BOX_COLOR_SWATCHES, isCustomHexColor } from '../utils/cellColors';
import { Heatmap } from './Heatmap';

interface CellInspectorProps {
  cell: CellWithStats;
  chartId: number;
  reminders: Reminder[];
  onClose: () => void;
  onUpdateCell: (
    cellId: number,
    patch: { text?: string; notes?: string; is_active_focus?: number; color_tag?: string }
  ) => Promise<void>;
  onToggleToday: (cellId: number) => Promise<void>;
  onZoomBlock: (blockX: number, blockY: number) => void;
  onCreateQuickReminder: (cell: CellWithStats, timeHHMM: string) => Promise<void>;
  onNavigateReminders: () => void;
}

export const CellInspector: React.FC<CellInspectorProps> = ({
  cell,
  reminders,
  onClose,
  onUpdateCell,
  onToggleToday,
  onZoomBlock,
  onCreateQuickReminder,
  onNavigateReminders,
}) => {
  const [text, setText] = useState(cell.text);
  const [notes, setNotes] = useState(cell.notes);
  const [heatmap, setHeatmap] = useState<HeatmapDay[]>([]);
  const [showQuickReminder, setShowQuickReminder] = useState(false);
  const [reminderTime, setReminderTime] = useState('08:30');
  const [savingReminder, setSavingReminder] = useState(false);

  useEffect(() => {
    setText(cell.text);
    setNotes(cell.notes);
    setShowQuickReminder(false);
    if (cell.type === 'action') {
      window.you.getCellHeatmap(cell.id, 180).then(setHeatmap).catch(() => setHeatmap([]));
    } else {
      setHeatmap([]);
    }
  }, [cell.id, cell.text, cell.notes, cell.type, cell.completed_today]);

  const cellReminders = reminders.filter((r) => r.cell_id === cell.id);

  const commitText = async () => {
    if (text !== cell.text) {
      await onUpdateCell(cell.id, { text });
    }
  };

  const commitNotes = async () => {
    if (notes !== cell.notes) {
      await onUpdateCell(cell.id, { notes });
    }
  };

  const handleQuickReminderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingReminder(true);
    try {
      await onCreateQuickReminder(cell, reminderTime);
      setShowQuickReminder(false);
    } finally {
      setSavingReminder(false);
    }
  };

  const typeLabel =
    cell.type === 'core'
      ? 'Central Life Goal'
      : cell.type === 'pillar_center' || cell.type === 'pillar_outer'
      ? 'Pillar (Synced Across Grid)'
      : `Habit Action · ${cell.pillar_name}`;

  return (
    <aside
      className="no-print flex h-full w-[328px] shrink-0 flex-col border-l overflow-y-auto"
      style={{
        backgroundColor: 'var(--paper-elevated)',
        borderColor: 'var(--rule-hairline)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between border-b px-5 py-3.5"
        style={{ borderColor: 'var(--rule-hairline)' }}
      >
        <div>
          <p
            className="text-[10px] font-semibold uppercase tracking-[0.14em]"
            style={{ color: 'var(--accent)' }}
          >
            {typeLabel}
          </p>
          <p className="font-mono text-[11px] mt-0.5" style={{ color: 'var(--ink-muted)' }}>
            Cell ({cell.grid_x + 1}, {cell.grid_y + 1})
          </p>
        </div>
        <button
          onClick={onClose}
          className="rounded p-1.5 transition hover:opacity-80"
          style={{ color: 'var(--ink-muted)' }}
          title="Close Inspector"
        >
          <X size={16} />
        </button>
      </div>

      <div className="flex flex-col gap-5 p-5">
        {/* Editable Text */}
        <div>
          <label
            className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider"
            style={{ color: 'var(--ink-muted)' }}
          >
            {cell.type === 'core'
              ? 'Main Goal'
              : cell.type === 'action'
              ? 'Controllable Habit'
              : 'Pillar Name'}
          </label>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={commitText}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            rows={3}
            placeholder={
              cell.type === 'core'
                ? 'e.g. 2027 is my best year yet'
                : cell.type === 'action'
                ? 'Write a simple, controllable daily habit...'
                : 'Name this life pillar...'
            }
            className="w-full resize-none rounded-md border px-3 py-2 font-serif text-[15px] leading-snug outline-none transition"
            style={{
              backgroundColor: 'var(--paper-bg)',
              borderColor: 'var(--rule-hairline)',
              color: 'var(--ink)',
            }}
          />
          {(cell.type === 'pillar_center' || cell.type === 'pillar_outer') && (
            <p className="mt-1.5 text-[11px]" style={{ color: 'var(--ink-muted)' }}>
              Changes automatically mirror between the center 3×3 ring and outer pillar block.
            </p>
          )}
        </div>

        {/* Action-only Execution Controls */}
        {cell.type === 'action' && (
          <div className="flex flex-col gap-2.5">
            {/* Check off today button */}
            <button
              onClick={() => onToggleToday(cell.id)}
              className="flex items-center justify-between rounded-md border px-3.5 py-2.5 text-sm font-medium transition"
              style={{
                backgroundColor: cell.completed_today ? 'var(--done-bg)' : 'var(--paper-bg)',
                borderColor: cell.completed_today ? 'var(--done-ink)' : 'var(--rule-hairline)',
                color: cell.completed_today ? 'var(--done-ink)' : 'var(--ink)',
              }}
            >
              <span className="flex items-center gap-2">
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                    cell.completed_today ? 'animate-ink-stamp' : ''
                  }`}
                  style={{
                    borderColor: cell.completed_today ? 'var(--done-ink)' : 'var(--ink-muted)',
                    backgroundColor: cell.completed_today ? 'var(--done-ink)' : 'transparent',
                    color: '#fff',
                  }}
                >
                  {cell.completed_today && <Check size={12} strokeWidth={3} />}
                </span>
                {cell.completed_today ? 'Stamped Done Today' : 'Check Off Today'}
              </span>
              <span className="font-mono text-[11px]" style={{ opacity: 0.75 }}>
                {formatDateISO()}
              </span>
            </button>

            {/* Active Focus Toggle */}
            <button
              onClick={() =>
                onUpdateCell(cell.id, { is_active_focus: cell.is_active_focus === 1 ? 0 : 1 })
              }
              className="flex items-center justify-between rounded-md border px-3.5 py-2 text-xs font-medium transition"
              style={{
                backgroundColor: cell.is_active_focus === 1 ? 'var(--accent-soft)' : 'var(--paper-bg)',
                borderColor: cell.is_active_focus === 1 ? 'var(--accent)' : 'var(--rule-hairline)',
                color: cell.is_active_focus === 1 ? 'var(--accent)' : 'var(--ink-secondary)',
              }}
            >
              <span className="flex items-center gap-2">
                <Star
                  size={14}
                  fill={cell.is_active_focus === 1 ? 'currentColor' : 'none'}
                />
                {cell.is_active_focus === 1
                  ? 'Active Daily Focus (On Today Sheet)'
                  : 'Pin to Today’s Focus Sheet'}
              </span>
            </button>

            {/* Visual Decay Warning */}
            {cell.is_decaying && (
              <div
                className="flex items-start gap-2 rounded-md border px-3 py-2 text-xs"
                style={{
                  backgroundColor: 'var(--decay-bg)',
                  borderColor: 'var(--decay-ink)',
                  color: 'var(--decay-ink)',
                }}
              >
                <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                <div>
                  <div className="font-semibold">Blind Spot Radar Alert</div>
                  <div className="opacity-90">
                    {cell.days_since_last !== null
                      ? `Unchecked for ${cell.days_since_last} days. Re-commit or unpin.`
                      : 'Pinned to Focus but never checked in yet.'}
                  </div>
                </div>
              </div>
            )}

            {/* Streak Telemetry */}
            <div className="grid grid-cols-3 gap-2 pt-1">
              <div
                className="rounded-md border p-2.5 text-center"
                style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}
              >
                <div
                  className="flex items-center justify-center gap-1 font-serif text-lg font-semibold"
                  style={{ color: 'var(--accent)' }}
                >
                  <Flame size={14} />
                  {cell.current_streak}
                </div>
                <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  Streak
                </div>
              </div>
              <div
                className="rounded-md border p-2.5 text-center"
                style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}
              >
                <div className="font-serif text-lg font-semibold" style={{ color: 'var(--ink)' }}>
                  {cell.best_streak}
                </div>
                <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  Best
                </div>
              </div>
              <div
                className="rounded-md border p-2.5 text-center"
                style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}
              >
                <div className="font-serif text-lg font-semibold" style={{ color: 'var(--ink)' }}>
                  {cell.total_completions}
                </div>
                <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  Total
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Custom Box Color Picker */}
        <div
          className="rounded-md border p-3.5"
          style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}
        >
          <div className="mb-2 flex items-center justify-between">
            <span
              className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--ink-secondary)' }}
            >
              <Palette size={12} />
              Box Color
            </span>
            {isCustomHexColor(cell.color_tag) && (
              <button
                type="button"
                onClick={() => onUpdateCell(cell.id, { color_tag: '' })}
                className="flex items-center gap-1 text-[10px] font-medium hover:underline"
                style={{ color: 'var(--accent)' }}
              >
                <RotateCcw size={10} />
                Reset
              </button>
            )}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {BOX_COLOR_SWATCHES.map((sw) => {
              const active = cell.color_tag?.toLowerCase() === sw.hex.toLowerCase();
              return (
                <button
                  key={sw.hex}
                  type="button"
                  title={sw.name}
                  onClick={() => onUpdateCell(cell.id, { color_tag: sw.hex })}
                  className="h-6 w-6 rounded-full border transition hover:scale-110"
                  style={{
                    backgroundColor: sw.hex,
                    borderColor: active ? 'var(--ink)' : 'rgba(120,120,120,0.35)',
                    boxShadow: active ? '0 0 0 2px var(--accent)' : undefined,
                  }}
                />
              );
            })}
          </div>
          <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-xs" style={{ color: 'var(--ink-secondary)' }}>
            <input
              type="color"
              value={isCustomHexColor(cell.color_tag) ? cell.color_tag : '#FDE047'}
              onChange={(e) => onUpdateCell(cell.id, { color_tag: e.target.value })}
              className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
            />
            <span>Pick any custom color</span>
          </label>
        </div>

        {/* Zoom to Block shortcut */}
        <button
          onClick={() => onZoomBlock(cell.block_x, cell.block_y)}
          className="flex items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-medium transition hover:opacity-85"
          style={{
            backgroundColor: 'var(--paper-muted)',
            borderColor: 'var(--rule-hairline)',
            color: 'var(--ink-secondary)',
          }}
        >
          <Maximize2 size={13} />
          Zoom Into This 3×3 Block
        </button>

        {/* Reminders tied to this cell */}
        {cell.type === 'action' && (
          <div
            className="rounded-md border p-3.5"
            style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}
          >
            <div className="flex items-center justify-between mb-2">
              <span
                className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--ink-secondary)' }}
              >
                <Bell size={12} />
                Reminders ({cellReminders.length})
              </span>
              <button
                onClick={() => setShowQuickReminder(!showQuickReminder)}
                className="text-[11px] font-medium underline"
                style={{ color: 'var(--accent)' }}
              >
                {showQuickReminder ? 'Cancel' : '+ Add Time'}
              </button>
            </div>

            {cellReminders.length > 0 && (
              <div className="space-y-1.5 mb-2">
                {cellReminders.map((r) => (
                  <button
                    key={r.id}
                    onClick={onNavigateReminders}
                    className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs transition hover:opacity-80"
                    style={{ backgroundColor: 'var(--paper-muted)', color: 'var(--ink)' }}
                  >
                    <span className="font-mono font-semibold">{r.time_hhmm}</span>
                    <span className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                      {r.days.length === ALL_DAYS.length ? 'Daily' : r.days.join(', ')}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {showQuickReminder ? (
              <form onSubmit={handleQuickReminderSubmit} className="mt-2 flex items-center gap-2">
                <input
                  type="time"
                  value={reminderTime}
                  onChange={(e) => setReminderTime(e.target.value)}
                  required
                  className="flex-1 rounded border px-2 py-1 font-mono text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--paper-elevated)',
                    borderColor: 'var(--rule-hairline)',
                    color: 'var(--ink)',
                  }}
                />
                <button
                  type="submit"
                  disabled={savingReminder}
                  className="rounded px-3 py-1 text-xs font-medium"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
                >
                  Save
                </button>
              </form>
            ) : (
              cellReminders.length === 0 && (
                <p className="text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                  Schedule a daily desktop notification for this habit.
                </p>
              )
            )}
          </div>
        )}

        {/* Notes */}
        <div>
          <label
            className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider"
            style={{ color: 'var(--ink-muted)' }}
          >
            Margin Notes & Trigger Cue
          </label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={commitNotes}
            rows={3}
            placeholder="When, where, and how will you execute this?"
            className="w-full resize-none rounded-md border px-3 py-2 text-xs leading-relaxed outline-none"
            style={{
              backgroundColor: 'var(--paper-bg)',
              borderColor: 'var(--rule-hairline)',
              color: 'var(--ink)',
            }}
          />
        </div>

        {/* 180-day Contribution Heatmap */}
        {cell.type === 'action' && (
          <div>
            <div className="mb-2 flex items-center justify-between">
              <span
                className="text-[11px] font-medium uppercase tracking-wider"
                style={{ color: 'var(--ink-muted)' }}
              >
                6-Month Habit Ink Trail
              </span>
            </div>
            <div
              className="rounded-md border p-3"
              style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}
            >
              <Heatmap data={heatmap} days={168} maxLevel={1} compact />
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
