import React from 'react';
import {
  Bell,
  BookOpen,
  CheckSquare,
  Compass,
  Flame,
  Grid3X3,
  LayoutGrid,
  type LucideIcon,
  Pin,
  PinOff,
  Power,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type { WidgetId, WidgetInstanceState } from '../../shared/types';

interface WidgetsViewProps {
  widgetStates: Record<WidgetId, WidgetInstanceState>;
  onOpenWidget: (id: WidgetId) => Promise<void>;
  onCloseWidget: (id: WidgetId) => Promise<void>;
  onCloseAllWidgets: () => Promise<void>;
  onToggleAlwaysOnTop: (id: WidgetId, next: boolean) => Promise<void>;
  onNotifyToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const WIDGET_CATALOG: Array<{
  id: WidgetId;
  title: string;
  subtitle: string;
  description: string;
  icon: LucideIcon;
  sizeLabel: string;
}> = [
  {
    id: 'goal-compass',
    title: 'Goal Compass (3×3)',
    subtitle: 'Main Goal & 8 Pillars',
    description:
      'Keeps your central life goal and 8 synced pillars right on your desktop so your north star never drifts out of sight.',
    icon: Compass,
    sizeLabel: '320 × 340',
  },
  {
    id: 'today-tasks',
    title: 'Today’s Focus Tasks',
    subtitle: 'Interactive Daily Checklist',
    description:
      'Stamp your pinned daily focus habits complete directly from your desktop—instant streak & progress sync with YOU.',
    icon: CheckSquare,
    sizeLabel: '320 × 380',
  },
  {
    id: 'mini-mandala',
    title: 'Mini 9×9 Mandala Glance',
    subtitle: 'All 81 Boxes Live',
    description:
      'A crisp miniature view of your full 9×9 Harada sheet showing custom box colors, focus dots, and completed stamps.',
    icon: Grid3X3,
    sizeLabel: '370 × 390',
  },
  {
    id: 'streak-pulse',
    title: 'Streak Pulse & Heatmap',
    subtitle: '14-Week Ink Momentum',
    description:
      'Live total stamps, longest streak, Blind Spot Radar count, and compact 14-week contribution heatmap.',
    icon: Flame,
    sizeLabel: '340 × 260',
  },
  {
    id: 'next-reminders',
    title: 'Upcoming Reminders',
    subtitle: 'Live Countdowns & Toggles',
    description:
      'See exact countdowns to your next daily nudges and pause or enable reminders right from your desk.',
    icon: Bell,
    sizeLabel: '310 × 270',
  },
  {
    id: 'micro-journal',
    title: 'Desk Micro-Journal',
    subtitle: '3-Line Sticky Reflection',
    description:
      'A ruled-paper desktop note for Today’s Win, Bottleneck, and Tomorrow’s #1 Priority—auto-saved straight to your .mmb file.',
    icon: BookOpen,
    sizeLabel: '350 × 320',
  },
];

export const WidgetsView: React.FC<WidgetsViewProps> = ({
  widgetStates,
  onOpenWidget,
  onCloseWidget,
  onCloseAllWidgets,
  onToggleAlwaysOnTop,
  onNotifyToast,
}) => {
  const [syncingNative, setSyncingNative] = React.useState(false);
  const activeCount = Object.values(widgetStates).filter((w) => w.open).length;

  const handleSyncNative = async () => {
    setSyncingNative(true);
    try {
      const res = await window.you.syncNativeMacWidgets();
      if (res.ok) {
        onNotifyToast('Synced & registered all 5 YOU widgets with macOS Widget Gallery!', 'success');
      } else {
        onNotifyToast(res.error || 'Could not register macOS widgets.', 'error');
      }
    } finally {
      setSyncingNative(false);
    }
  };

  const handleLaunchEssentialSet = async () => {
    await onOpenWidget('goal-compass');
    await onOpenWidget('today-tasks');
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      {/* Header */}
      <header
        className="titlebar-drag flex shrink-0 items-center justify-between border-b px-6 py-3"
        style={{ backgroundColor: 'var(--sidebar-bg)', borderColor: 'var(--rule-hairline)' }}
      >
        <div className="titlebar-no-drag flex items-center gap-2.5">
          <LayoutGrid size={15} style={{ color: 'var(--accent)' }} />
          <span className="font-serif text-base font-semibold" style={{ color: 'var(--ink)' }}>
            Floating Desktop Widgets
          </span>
          <span
            className="rounded-full px-2 py-0.5 font-mono text-[10px]"
            style={{ backgroundColor: 'var(--paper-muted)', color: 'var(--ink-muted)' }}
          >
            {activeCount} active
          </span>
        </div>

        <div className="titlebar-no-drag flex items-center gap-2">
          <button
            onClick={handleLaunchEssentialSet}
            className="flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition hover:opacity-90"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
          >
            <Sparkles size={13} />
            Launch Essential Desk Set
          </button>
          {activeCount > 0 && (
            <button
              onClick={onCloseAllWidgets}
              className="flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition hover:opacity-85"
              style={{
                backgroundColor: 'var(--paper-bg)',
                borderColor: 'var(--rule-hairline)',
                color: 'var(--ink-secondary)',
              }}
            >
              <Power size={13} />
              Close All
            </button>
          )}
        </div>
      </header>

      <div className="flex-1 overflow-auto p-6 md:p-8">
        <div className="mx-auto max-w-[1040px] space-y-5">
          {/* OFFICIAL NATIVE MACOS WIDGET GALLERY CARD */}
          <div
            className="paper-sheet rounded-[6px] border p-5"
            style={{ borderColor: 'var(--accent)', backgroundColor: 'var(--paper-elevated)' }}
          >
            <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <div
                  className="text-[10px] font-semibold uppercase tracking-[0.16em]"
                  style={{ color: 'var(--accent)' }}
                >
                  Native macOS WidgetKit Extension Included
                </div>
                <h2 className="mt-0.5 font-serif text-lg font-semibold" style={{ color: 'var(--ink)' }}>
                  Add YOU to the Official macOS Desktop & Notification Center
                </h2>
                <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                  Right-click anywhere on your Mac Desktop → <strong>Edit Widgets…</strong> → search <strong>“YOU”</strong> to drag any of our 5 native paper widgets (<em>Goal Compass</em>, <em>Today’s Focus Habits</em>, <em>Mini 9×9 Sheet</em>, <em>Streak Pulse &amp; Heatmap</em>, and <em>Reminders &amp; Micro-Journal</em>) directly onto your wallpaper or Notification Center.
                </p>
              </div>
              <button
                onClick={handleSyncNative}
                disabled={syncingNative}
                className="flex shrink-0 items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-text)' }}
              >
                <RefreshCw size={13} className={syncingNative ? 'animate-spin' : ''} />
                {syncingNative ? 'Syncing…' : 'Sync macOS Widgets'}
              </button>
            </div>
          </div>

          <div className="paper-sheet rounded-[4px] p-5">
            <p className="text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
              <strong>Cross-Platform Floating Desk Widgets (macOS, Windows &amp; Linux):</strong> You can also launch interactive floating paper cards below if you want Always-on-Top checklist check-offs or sticky micro-journal editing while working in other apps.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {WIDGET_CATALOG.map((w) => {
              const Icon = w.icon;
              const state = widgetStates[w.id];
              const isOpen = Boolean(state?.open);
              const pinned = Boolean(state?.alwaysOnTop);

              return (
                <div
                  key={w.id}
                  className="paper-sheet flex flex-col justify-between rounded-[6px] p-5 transition"
                  style={{
                    boxShadow: isOpen ? `0 0 0 1.5px var(--accent), 0 10px 24px -10px rgba(0,0,0,0.14)` : undefined,
                  }}
                >
                  <div>
                    <div className="mb-3 flex items-start justify-between">
                      <div
                        className="flex h-9 w-9 items-center justify-center rounded-lg border"
                        style={{
                          backgroundColor: isOpen ? 'var(--accent)' : 'var(--paper-muted)',
                          borderColor: isOpen ? 'var(--accent)' : 'var(--rule-hairline)',
                          color: isOpen ? 'var(--accent-text)' : 'var(--accent)',
                        }}
                      >
                        <Icon size={17} />
                      </div>
                      <span
                        className="rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold"
                        style={{
                          backgroundColor: isOpen ? 'var(--done-bg)' : 'var(--paper-muted)',
                          color: isOpen ? 'var(--done-ink)' : 'var(--ink-muted)',
                        }}
                      >
                        {isOpen ? 'On Desktop' : w.sizeLabel}
                      </span>
                    </div>

                    <h3 className="font-serif text-base font-semibold" style={{ color: 'var(--ink)' }}>
                      {w.title}
                    </h3>
                    <div
                      className="text-[10px] font-semibold uppercase tracking-wider"
                      style={{ color: 'var(--accent)' }}
                    >
                      {w.subtitle}
                    </div>
                    <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--ink-secondary)' }}>
                      {w.description}
                    </p>
                  </div>

                  <div className="mt-5 flex items-center gap-2 border-t pt-3.5" style={{ borderColor: 'var(--rule-hairline)' }}>
                    <button
                      onClick={() => (isOpen ? onCloseWidget(w.id) : onOpenWidget(w.id))}
                      className="flex-1 rounded-md py-1.5 text-xs font-semibold transition hover:opacity-90"
                      style={{
                        backgroundColor: isOpen ? 'var(--paper-muted)' : 'var(--accent)',
                        color: isOpen ? 'var(--ink)' : 'var(--accent-text)',
                        border: isOpen ? '1px solid var(--rule-hairline)' : 'none',
                      }}
                    >
                      {isOpen ? 'Close Widget' : 'Show on Desktop'}
                    </button>

                    <button
                      onClick={() => onToggleAlwaysOnTop(w.id, !pinned)}
                      title={pinned ? 'Always on Top: ON (click to unpin)' : 'Pin Always on Top'}
                      className="flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition hover:opacity-85"
                      style={{
                        backgroundColor: pinned ? 'var(--accent-soft)' : 'var(--paper-bg)',
                        borderColor: pinned ? 'var(--accent)' : 'var(--rule-hairline)',
                        color: pinned ? 'var(--accent)' : 'var(--ink-muted)',
                      }}
                    >
                      {pinned ? <Pin size={12} /> : <PinOff size={12} />}
                      {pinned ? 'Top' : 'Desk'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
