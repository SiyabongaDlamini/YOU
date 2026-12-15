import React, { useMemo } from 'react';
import { formatDateISO, shiftDateISO } from '../../shared/grid';
import type { HeatmapDay } from '../../shared/types';

interface HeatmapProps {
  data: HeatmapDay[];
  days?: number;
  maxLevel?: number;
  compact?: boolean;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const Heatmap: React.FC<HeatmapProps> = ({
  data,
  days = 365,
  maxLevel = 4,
  compact = false,
}) => {
  const { weeks, monthLabels } = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of data) {
      map.set(d.date, d.count);
    }

    const todayISO = formatDateISO();
    const startISO = shiftDateISO(todayISO, -(days - 1));
    const [sy, sm, sd] = startISO.split('-').map(Number);
    const startDate = new Date(sy, sm - 1, sd);
    // Align start to Sunday so columns are crisp 7-day weeks
    const padStart = startDate.getDay();
    const alignedStartISO = shiftDateISO(startISO, -padStart);

    const cells: Array<{ date: string; count: number; inRange: boolean }> = [];
    let cursor = alignedStartISO;
    while (cursor <= todayISO) {
      cells.push({
        date: cursor,
        count: map.get(cursor) ?? 0,
        inRange: cursor >= startISO,
      });
      cursor = shiftDateISO(cursor, 1);
    }

    const weeksArr: Array<Array<{ date: string; count: number; inRange: boolean }>> = [];
    for (let i = 0; i < cells.length; i += 7) {
      weeksArr.push(cells.slice(i, i + 7));
    }

    const labels: Array<{ weekIndex: number; label: string }> = [];
    let lastMonth = -1;
    weeksArr.forEach((week, idx) => {
      const firstValid = week.find((c) => c.inRange);
      if (!firstValid) return;
      const m = Number(firstValid.date.split('-')[1]) - 1;
      if (m !== lastMonth) {
        labels.push({ weekIndex: idx, label: MONTH_NAMES[m] });
        lastMonth = m;
      }
    });

    return { weeks: weeksArr, monthLabels: labels };
  }, [data, days]);

  const squareSize = compact ? 9 : 11;
  const gap = compact ? 2 : 3;

  const getFillVar = (count: number): string => {
    if (count <= 0) return 'var(--heat-0)';
    if (maxLevel === 1) return 'var(--heat-4)';
    if (count === 1) return 'var(--heat-1)';
    if (count === 2) return 'var(--heat-2)';
    if (count <= 4) return 'var(--heat-3)';
    return 'var(--heat-4)';
  };

  return (
    <div className="w-full overflow-x-auto pb-1">
      <div className="inline-block">
        {/* Month headers */}
        <div
          className="relative mb-1 text-[10px] font-medium"
          style={{ color: 'var(--ink-muted)', height: 14, width: weeks.length * (squareSize + gap) }}
        >
          {monthLabels.map((m, i) => (
            <span
              key={`${m.label}-${i}`}
              className="absolute"
              style={{ left: m.weekIndex * (squareSize + gap) }}
            >
              {m.label}
            </span>
          ))}
        </div>

        {/* Columns of 7 days */}
        <div className="flex" style={{ gap }}>
          {weeks.map((week, wIdx) => (
            <div key={wIdx} className="flex flex-col" style={{ gap }}>
              {week.map((day) => (
                <div
                  key={day.date}
                  title={`${day.date}: ${day.count} ${day.count === 1 ? 'check-in' : 'check-ins'}`}
                  style={{
                    width: squareSize,
                    height: squareSize,
                    borderRadius: 2,
                    backgroundColor: day.inRange ? getFillVar(day.count) : 'transparent',
                    opacity: day.inRange ? 1 : 0,
                  }}
                />
              ))}
            </div>
          ))}
        </div>

        {/* Legend */}
        <div
          className="mt-2 flex items-center justify-end gap-1.5 text-[10px]"
          style={{ color: 'var(--ink-muted)' }}
        >
          <span>Less</span>
          {[0, 1, 2, 3, 4].map((lvl) => (
            <span
              key={lvl}
              style={{
                width: 9,
                height: 9,
                borderRadius: 2,
                backgroundColor: `var(--heat-${lvl})`,
                display: 'inline-block',
              }}
            />
          ))}
          <span>More</span>
        </div>
      </div>
    </div>
  );
};
