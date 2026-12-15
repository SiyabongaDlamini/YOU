import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BarChart3, Flame, Trophy } from 'lucide-react';
import type { CellWithStats, Chart, HeatmapDay, PillarTelemetry } from '../../shared/types';
import { Heatmap } from './Heatmap';

interface InsightsViewProps {
  chart: Chart;
  cells: CellWithStats[];
  pillarTelemetry: PillarTelemetry[];
  onInspectCell: (cellId: number) => void;
}

export const InsightsView: React.FC<InsightsViewProps> = ({
  chart,
  cells,
  pillarTelemetry,
  onInspectCell,
}) => {
  const [chartHeatmap, setChartHeatmap] = useState<HeatmapDay[]>([]);

  useEffect(() => {
    window.you.getChartHeatmap(chart.id, 365).then(setChartHeatmap).catch(() => setChartHeatmap([]));
  }, [chart.id, cells]);

  const summary = useMemo(() => {
    const actions = cells.filter((c) => c.type === 'action');
    const totalStamps = actions.reduce((acc, c) => acc + c.total_completions, 0);
    const bestStreak = actions.reduce((acc, c) => Math.max(acc, c.best_streak), 0);
    const activeStreaks = actions.filter((c) => c.current_streak > 0).length;
    const decaying = actions.filter((c) => c.is_decaying);
    const topStreaks = [...actions]
      .filter((c) => c.text.trim().length > 0 && (c.current_streak > 0 || c.total_completions > 0))
      .sort((a, b) => b.current_streak - a.current_streak || b.total_completions - a.total_completions)
      .slice(0, 8);
    const maxPillar30 = Math.max(1, ...pillarTelemetry.map((p) => p.completionsLast30Days));
    return { totalStamps, bestStreak, activeStreaks, decaying, topStreaks, maxPillar30 };
  }, [cells, pillarTelemetry]);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <header
        className="titlebar-drag flex shrink-0 items-center justify-between border-b px-6 py-3"
        style={{ backgroundColor: 'var(--sidebar-bg)', borderColor: 'var(--rule-hairline)' }}
      >
        <div className="titlebar-no-drag flex items-center gap-2.5">
          <BarChart3 size={15} style={{ color: 'var(--accent)' }} />
          <span className="font-serif text-base font-semibold" style={{ color: 'var(--ink)' }}>
            365-Day Heatmaps & Telemetry
          </span>
        </div>
        <span className="titlebar-no-drag font-mono text-[11px]" style={{ color: 'var(--ink-muted)' }}>
          Computed live from SQLite .mmb
        </span>
      </header>

      <div className="flex-1 overflow-auto p-6 md:p-8">
        <div className="mx-auto max-w-[1040px] space-y-6">
          {/* Top KPI strip */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              { label: 'Total Ink Stamps', value: summary.totalStamps, accent: true },
              { label: 'Longest Habit Streak', value: `${summary.bestStreak}d`, accent: false },
              { label: 'Live Streaks Now', value: summary.activeStreaks, accent: false },
              { label: 'Blind Spot Alerts', value: summary.decaying.length, accent: summary.decaying.length > 0 },
            ].map((kpi) => (
              <div key={kpi.label} className="paper-sheet rounded-[4px] p-4">
                <div
                  className="font-serif text-2xl font-bold"
                  style={{ color: kpi.accent ? 'var(--accent)' : 'var(--ink)' }}
                >
                  {kpi.value}
                </div>
                <div className="mt-1 text-[11px] uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  {kpi.label}
                </div>
              </div>
            ))}
          </div>

          {/* 365-Day Contribution Heatmap */}
          <section className="paper-sheet rounded-[4px] p-6">
            <div className="mb-4 flex items-end justify-between border-b pb-3" style={{ borderColor: 'var(--rule-hairline)' }}>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em]" style={{ color: 'var(--accent)' }}>
                  Annual Consistency Ledger
                </p>
                <h2 className="mt-0.5 font-serif text-xl font-semibold" style={{ color: 'var(--ink)' }}>
                  365-Day Execution Heatmap
                </h2>
              </div>
              <span className="font-mono text-xs" style={{ color: 'var(--ink-muted)' }}>
                {chartHeatmap.length} active {chartHeatmap.length === 1 ? 'day' : 'days'} logged
              </span>
            </div>
            <Heatmap data={chartHeatmap} days={365} maxLevel={4} />
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Pillar Balance (7 cols) */}
            <section className="paper-sheet rounded-[4px] p-6 lg:col-span-7">
              <div className="mb-4 border-b pb-3" style={{ borderColor: 'var(--rule-hairline)' }}>
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em]" style={{ color: 'var(--accent)' }}>
                  8-Pillar Balance (Last 30 Days)
                </p>
                <h3 className="mt-0.5 font-serif text-lg font-semibold" style={{ color: 'var(--ink)' }}>
                  Where Your Energy Actually Goes
                </h3>
              </div>

              <div className="space-y-3.5">
                {pillarTelemetry.map((p) => {
                  const widthPct = Math.round((p.completionsLast30Days / summary.maxPillar30) * 100);
                  return (
                    <div key={p.pillarIndex}>
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span className="font-serif font-semibold" style={{ color: 'var(--ink)' }}>
                          {p.name}
                        </span>
                        <div className="flex items-center gap-3 font-mono text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                          <span>{p.filledActions}/8 filled</span>
                          {p.decayingCount > 0 && (
                            <span className="flex items-center gap-0.5" style={{ color: 'var(--decay-ink)' }}>
                              <AlertTriangle size={11} /> {p.decayingCount}
                            </span>
                          )}
                          <span className="font-semibold" style={{ color: 'var(--ink)' }}>
                            {p.completionsLast30Days} check-ins
                          </span>
                        </div>
                      </div>
                      <div
                        className="h-2 w-full overflow-hidden rounded-full"
                        style={{ backgroundColor: 'var(--paper-muted)' }}
                      >
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${p.completionsLast30Days > 0 ? Math.max(6, widthPct) : 0}%`,
                            backgroundColor: 'var(--accent)',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Streak Leaderboard & Blind Spots (5 cols) */}
            <section className="paper-sheet rounded-[4px] p-6 lg:col-span-5">
              <div className="mb-4 border-b pb-3" style={{ borderColor: 'var(--rule-hairline)' }}>
                <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em]" style={{ color: 'var(--accent)' }}>
                  <Trophy size={12} />
                  Momentum & Blind Spots
                </p>
                <h3 className="mt-0.5 font-serif text-lg font-semibold" style={{ color: 'var(--ink)' }}>
                  Top Habit Streaks
                </h3>
              </div>

              {summary.topStreaks.length === 0 ? (
                <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-muted)' }}>
                  Check off habits on your Today Check Sheet to start building streaks and filling your 365-day ink heatmap.
                </p>
              ) : (
                <div className="space-y-2">
                  {summary.topStreaks.map((cell) => (
                    <button
                      key={cell.id}
                      onClick={() => onInspectCell(cell.id)}
                      className="flex w-full items-center justify-between gap-2 rounded border px-3 py-2 text-left transition hover:opacity-85"
                      style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium" style={{ color: 'var(--ink)' }}>
                          {cell.text}
                        </div>
                        <div className="text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                          {cell.pillar_name} · {cell.total_completions} total
                        </div>
                      </div>
                      <span
                        className="flex shrink-0 items-center gap-1 font-mono text-xs font-bold"
                        style={{ color: 'var(--accent)' }}
                      >
                        <Flame size={12} />
                        {cell.current_streak}d
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {summary.decaying.length > 0 && (
                <div className="mt-5 border-t pt-4" style={{ borderColor: 'var(--rule-hairline)' }}>
                  <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--decay-ink)' }}>
                    <AlertTriangle size={12} />
                    Blind Spot Radar ({summary.decaying.length})
                  </div>
                  <div className="space-y-1.5">
                    {summary.decaying.map((c) => (
                      <button
                        key={c.id}
                        onClick={() => onInspectCell(c.id)}
                        className="flex w-full items-center justify-between rounded px-2.5 py-1.5 text-left text-xs"
                        style={{ backgroundColor: 'var(--decay-bg)', color: 'var(--decay-ink)' }}
                      >
                        <span className="truncate font-medium">{c.text}</span>
                        <span className="font-mono text-[10px] shrink-0 ml-2">
                          {c.days_since_last !== null ? `${c.days_since_last}d idle` : 'never'}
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
    </div>
  );
};
