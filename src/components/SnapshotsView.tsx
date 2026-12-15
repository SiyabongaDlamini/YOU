import React, { useMemo, useState } from 'react';
import { Camera, History, RotateCcw, Trash2 } from 'lucide-react';
import type { CellWithStats, Chart, Snapshot, SnapshotPayload } from '../../shared/types';

interface SnapshotsViewProps {
  chart: Chart;
  liveCells: CellWithStats[];
  snapshots: Snapshot[];
  onCreateSnapshot: (label: string, note: string) => Promise<void>;
  onDeleteSnapshot: (snapshotId: number) => Promise<void>;
  onRestoreSnapshot: (snapshotId: number) => Promise<void>;
}

export const SnapshotsView: React.FC<SnapshotsViewProps> = ({
  chart,
  liveCells,
  snapshots,
  onCreateSnapshot,
  onDeleteSnapshot,
  onRestoreSnapshot,
}) => {
  // Ordered oldest -> newest for the timeline slider!
  const chronological = useMemo(() => [...snapshots].reverse(), [snapshots]);
  const [selectedIndex, setSelectedIndex] = useState<number>(Math.max(0, chronological.length - 1));
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const clampedIdx = Math.min(selectedIndex, Math.max(0, chronological.length - 1));
  const activeSnapshot = chronological[clampedIdx] ?? null;

  const parsedPayload = useMemo<SnapshotPayload | null>(() => {
    if (!activeSnapshot) return null;
    try {
      return JSON.parse(activeSnapshot.payload_json) as SnapshotPayload;
    } catch {
      return null;
    }
  }, [activeSnapshot]);

  const liveMap = useMemo(() => {
    const m = new Map<string, CellWithStats>();
    for (const c of liveCells) m.set(`${c.grid_x},${c.grid_y}`, c);
    return m;
  }, [liveCells]);

  const snapMap = useMemo(() => {
    const m = new Map<string, SnapshotPayload['cells'][0]>();
    if (parsedPayload) {
      for (const c of parsedPayload.cells) m.set(`${c.grid_x},${c.grid_y}`, c);
    }
    return m;
  }, [parsedPayload]);

  const diffs = useMemo(() => {
    if (!parsedPayload) return [];
    const list: Array<{ x: number; y: number; thenText: string; nowText: string; type: string }> = [];
    for (const sc of parsedPayload.cells) {
      const live = liveMap.get(`${sc.grid_x},${sc.grid_y}`);
      if (!live) continue;
      if (sc.text.trim() !== live.text.trim()) {
        list.push({
          x: sc.grid_x,
          y: sc.grid_y,
          thenText: sc.text.trim(),
          nowText: live.text.trim(),
          type: sc.type,
        });
      }
    }
    return list;
  }, [parsedPayload, liveMap]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const defaultLabel = `Q${Math.floor(new Date().getMonth() / 3) + 1} ${new Date().getFullYear()} Snapshot`;
      await onCreateSnapshot(label.trim() || defaultLabel, note.trim());
      setLabel('');
      setNote('');
      setSelectedIndex(chronological.length);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <header
        className="titlebar-drag flex shrink-0 items-center justify-between border-b px-6 py-3"
        style={{ backgroundColor: 'var(--sidebar-bg)', borderColor: 'var(--rule-hairline)' }}
      >
        <div className="titlebar-no-drag flex items-center gap-2.5">
          <History size={15} style={{ color: 'var(--accent)' }} />
          <span className="font-serif text-base font-semibold" style={{ color: 'var(--ink)' }}>
            Time Travel · Immutable .mmb Snapshots
          </span>
        </div>
        <span className="titlebar-no-drag font-mono text-[11px]" style={{ color: 'var(--ink-muted)' }}>
          {chronological.length} saved {chronological.length === 1 ? 'edition' : 'editions'}
        </span>
      </header>

      <div className="flex-1 overflow-auto p-6 md:p-8">
        <div className="mx-auto max-w-[1040px] space-y-6">
          {/* Capture New Snapshot Card */}
          <section className="paper-sheet rounded-[4px] p-5">
            <form onSubmit={handleSave} className="flex flex-col gap-3 md:flex-row md:items-end">
              <div className="flex-1">
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  Snapshot Label (e.g. Q1 2027 Baseline)
                </label>
                <input
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={`Q${Math.floor(new Date().getMonth() / 3) + 1} ${chart.year} Checkpoint`}
                  className="w-full rounded-md border px-3 py-2 text-sm outline-none"
                  style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                />
              </div>
              <div className="flex-1">
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                  Archival Note (Optional)
                </label>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="What changed this quarter?"
                  className="w-full rounded-md border px-3 py-2 text-sm outline-none"
                  style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink)' }}
                />
              </div>
              <button
                type="submit"
                disabled={saving}
                className="flex shrink-0 items-center justify-center gap-1.5 rounded-md px-4 py-2 text-xs font-semibold transition hover:opacity-90"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                <Camera size={14} />
                {saving ? 'Capturing…' : 'Freeze Snapshot'}
              </button>
            </form>
          </section>

          {chronological.length === 0 ? (
            <div className="paper-sheet rounded-[4px] p-10 text-center">
              <p className="font-serif text-lg" style={{ color: 'var(--ink)' }}>
                No snapshots frozen yet.
              </p>
              <p className="mt-1 text-xs" style={{ color: 'var(--ink-muted)' }}>
                Freeze a snapshot at the start of every quarter so you can slide through time and see how your goals evolved.
              </p>
            </div>
          ) : (
            <section className="paper-sheet rounded-[4px] p-6">
              {/* Timeline Slider */}
              <div className="mb-6 border-b pb-5" style={{ borderColor: 'var(--rule-hairline)' }}>
                <div className="mb-2 flex items-center justify-between">
                  <div>
                    <div className="font-serif text-xl font-semibold" style={{ color: 'var(--ink)' }}>
                      {activeSnapshot?.label}
                    </div>
                    <div className="font-mono text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                      Captured {activeSnapshot ? new Date(activeSnapshot.created_at).toLocaleString() : ''}
                      {activeSnapshot?.note ? ` · ${activeSnapshot.note}` : ''}
                    </div>
                  </div>
                  {activeSnapshot && (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => onRestoreSnapshot(activeSnapshot.id)}
                        className="flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition hover:opacity-85"
                        style={{
                          backgroundColor: 'var(--paper-muted)',
                          borderColor: 'var(--rule-hairline)',
                          color: 'var(--ink)',
                        }}
                      >
                        <RotateCcw size={13} />
                        Restore This Edition
                      </button>
                      <button
                        onClick={() => onDeleteSnapshot(activeSnapshot.id)}
                        className="rounded-md border p-1.5 transition hover:opacity-80"
                        style={{ borderColor: 'var(--rule-hairline)', color: 'var(--ink-muted)' }}
                        title="Delete snapshot"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )}
                </div>

                {chronological.length > 1 && (
                  <div className="mt-4">
                    <input
                      type="range"
                      min={0}
                      max={chronological.length - 1}
                      value={clampedIdx}
                      onChange={(e) => setSelectedIndex(Number(e.target.value))}
                      className="w-full accent-[var(--accent)]"
                    />
                    <div className="mt-1 flex justify-between font-mono text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                      <span>{chronological[0]?.label}</span>
                      <span>
                        Edition {clampedIdx + 1} of {chronological.length}
                      </span>
                      <span>{chronological[chronological.length - 1]?.label}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Miniature 9x9 Visual Preview + Diffs */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="lg:col-span-7">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                    Archived 9×9 Sheet (Changed Cells Highlighted)
                  </p>
                  <div
                    className="grid grid-cols-3 border-2"
                    style={{ borderColor: 'var(--rule-strong)', backgroundColor: 'var(--rule-strong)', gap: 2 }}
                  >
                    {[0, 1, 2].map((by) =>
                      [0, 1, 2].map((bx) => (
                        <div
                          key={`${bx}-${by}`}
                          className="grid grid-cols-3"
                          style={{ backgroundColor: 'var(--rule-hairline)', gap: 1, aspectRatio: '1 / 1' }}
                        >
                          {[0, 1, 2].map((ly) =>
                            [0, 1, 2].map((lx) => {
                              const gx = bx * 3 + lx;
                              const gy = by * 3 + ly;
                              const sc = snapMap.get(`${gx},${gy}`);
                              const live = liveMap.get(`${gx},${gy}`);
                              const changed = sc && live && sc.text.trim() !== live.text.trim();
                              return (
                                <div
                                  key={`${gx}-${gy}`}
                                  className="flex items-center justify-center p-1 text-center overflow-hidden"
                                  style={{
                                    backgroundColor: changed
                                      ? 'var(--accent-soft)'
                                      : sc?.type === 'core'
                                      ? 'var(--core-bg)'
                                      : sc?.type === 'pillar_center' || sc?.type === 'pillar_outer'
                                      ? 'var(--pillar-bg)'
                                      : 'var(--paper-bg)',
                                    boxShadow: changed ? 'inset 0 0 0 1px var(--accent)' : undefined,
                                  }}
                                  title={sc?.text || ''}
                                >
                                  <span
                                    className="line-clamp-3 text-[8px] leading-tight"
                                    style={{
                                      color:
                                        sc?.type === 'core' || sc?.type === 'pillar_outer'
                                          ? 'var(--accent)'
                                          : 'var(--ink)',
                                      fontWeight: sc?.type === 'core' || sc?.type?.startsWith('pillar') ? 700 : 400,
                                    }}
                                  >
                                    {sc?.text || '·'}
                                  </span>
                                </div>
                              );
                            })
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Diffs vs Current Sheet */}
                <div className="lg:col-span-5">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--ink-muted)' }}>
                    Changes Since This Snapshot ({diffs.length})
                  </p>
                  {diffs.length === 0 ? (
                    <div
                      className="rounded-md border p-4 text-xs"
                      style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)', color: 'var(--ink-muted)' }}
                    >
                      Your live 9×9 sheet currently matches this snapshot identically.
                    </div>
                  ) : (
                    <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                      {diffs.map((d) => (
                        <div
                          key={`${d.x}-${d.y}`}
                          className="rounded-md border p-3 text-xs"
                          style={{ backgroundColor: 'var(--paper-bg)', borderColor: 'var(--rule-hairline)' }}
                        >
                          <div className="font-mono text-[10px]" style={{ color: 'var(--ink-muted)' }}>
                            Cell ({d.x + 1}, {d.y + 1})
                          </div>
                          <div className="mt-1 line-through opacity-65" style={{ color: 'var(--ink-secondary)' }}>
                            {d.thenText || '(blank)'}
                          </div>
                          <div className="mt-0.5 font-medium" style={{ color: 'var(--accent)' }}>
                            → {d.nowText || '(cleared)'}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
